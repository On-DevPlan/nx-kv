import {
  test,
  beforeEach,
} from 'node:test';
import assert from 'node:assert/strict';
import { topicKeyFor } from '../../src/modules/localtask/paths.js';
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
} from 'node:fs';
import {
  tmpdir,
} from 'node:os';
import {
  join,
} from 'node:path';
import {
  closeDb,
} from '../../src/core/db/index.js';
import {
  ACK_SUMMARY_HEADING,
  FEEDBACK_HEADING,
  PLAIN_FEEDBACK_HEADING,
  boldFeedback,
  buildFeedbackText,
} from '../../src/web/frontend/modules/board/feedback-text.js';
let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'nx-kv-feedback-compose-'));
  process.env.NX_KV_LOCALTASK_STORE = join(dir, 'localtasks.json');
  process.env.NX_KV_REPOS_STORE = join(dir, 'repos.json');
  process.env.NX_KV_DOCS_DIR = join(dir, 'docs');
});

test.after?.(() => {
  try { closeDb(); } catch { /* 尚未打开 */ }
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* 忽略 */
  }
});

const CWD = join(tmpdir(), 'nx-kv-feedback-compose-proj');

async function seedTask(text) {
  const svc = await import('../../src/modules/localtask/service.js');
  mkdirSync(CWD, { recursive: true });
  const { task } = await svc.addTask({ cwd: CWD, text });
  return { svc, id: task.id };
}

test('comment 不带 text：正文与 feedback 同构（标题行 + 锚定 + 本条意见），**不复制父任务正文**', async () => {
  const { svc, id } = await seedTask('---\nparent: "#9"\n---\n# 原任务\n\n第一段。\n\n第二段。');
  const res = await svc.feedbackTask({
    cwd: CWD,
    id,
    kind: 'comment',
    quote: '第一段。',
    feedback: '这里写得不对',
  });
  assert.equal(res.status, 'ok');
  assert.equal(res.task.status, 'pending');
  // 与 feedback 同构：标题行 + 锚定引文 + 本条意见
  assert.equal(
    res.task.text,
    [
      '# 原任务 反馈第 2 轮',
      '',
      '> 锚定：',
      '> 第一段。',
      '',
      '这里写得不对',
      '',
    ].join('\n')
  );
  // 父任务正文**不复制**进评论正文：原文在父任务那里（唯一真相），
  // 复制过来就是第二份会漂移的副本；agent 要读原文按链去读（提示词段给了 show 命令）。
  assert.ok(!res.task.text.includes('第二段。'), '父任务正文没被复制进来');
  assert.ok(!res.task.text.includes('## 反馈修改'), '不再用「反馈修改」段名（与 feedback 同构）');
  // T04：链 = task_links（type=comment）；#172 原则——评论是旁支批注，父任务保持活着
  assert.equal(res.parentId, id);
  const parent = await svc.getTask({ cwd: CWD, id });
  assert.equal(parent.status, 'pending', '评论不取消原任务（#172）');
  assert.ok(!parent.supersededBy, '原任务没有被取代');
});

test('comment 二次评论：两条**并行**旁支（都挂原任务下，各自独立且都活着，#177）', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n正文。');
  const first = await svc.feedbackTask({ cwd: CWD, id, kind: 'comment', feedback: '第一条评论' });
  const second = await svc.feedbackTask({ cwd: CWD, id, kind: 'comment', feedback: '第二条评论' });
  assert.notEqual(second.id, first.id, '两个不同节点');
  // 并行 = 各自只含本条评论（不串成链）
  assert.ok(first.task.text.includes('第一条评论'));
  assert.ok(!first.task.text.includes('第二条评论'), '第一条不含第二条');
  assert.ok(second.task.text.includes('第二条评论'));
  // 都活着；原任务也活着
  const firstTask = await svc.getTask({ cwd: CWD, id: first.id });
  assert.equal(firstTask.status, 'pending', '第一条评论任务不被取消（并行旁支）');
  assert.equal(second.task.status, 'pending');
  const parent = await svc.getTask({ cwd: CWD, id });
  assert.equal(parent.status, 'pending', '原任务保持');
  // 链结构：两个讨论任务的父都是原任务（并行，不是 #2 → #3 的链）
  const chain = await svc.taskChain({ cwd: CWD, id });
  const selfNode = chain.tree;
  const kidIds = (selfNode.children || []).map((c) => Number(c.id));
  assert.ok(kidIds.includes(Number(first.id)) && kidIds.includes(Number(second.id)), '两评论是同级子节点');
});

test('feedback 不带 text：正文 = 标题行（原题 + 反馈第 N 轮）+ 本轮反馈，不夹 callout', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n正文。');
  const res = await svc.feedbackTask({ cwd: CWD, id, kind: 'feedback', feedback: '重做意见\n第二行' });
  assert.equal(res.task.text, '# 原任务 反馈第 2 轮\n\n重做意见\n第二行\n');
  assert.ok(!res.task.text.includes('[!'), '正文不含 callout');
  assert.ok(!res.task.text.includes('**'), '整段都是反馈，不再逐行加粗');
});

test('feedback 多轮：每轮正文只有自己的反馈，历史不进正文（也不再叠轮次后缀）', async () => {
  const { svc, id } = await seedTask('# 把滚动改成瞬时\n\n原始需求：不要平滑滚动。');
  const r2 = await svc.feedbackTask({ cwd: CWD, id, kind: 'feedback', feedback: '第一次反馈' });
  assert.equal(r2.task.text, '# 把滚动改成瞬时 反馈第 2 轮\n\n第一次反馈\n');
  const r3 = await svc.feedbackTask({ cwd: CWD, id: r2.task.id, kind: 'feedback', feedback: '第二次反馈' });
  assert.equal(r3.task.text, '# 把滚动改成瞬时 反馈第 3 轮\n\n第二次反馈\n', '标题不叠「反馈第 2 轮 反馈第 3 轮」');
  assert.ok(!r3.task.text.includes('第一次反馈'), '上一轮反馈不复制');
  assert.ok(!r3.task.text.includes('原始需求'), '原始需求不在新一轮正文（在 #' + id + ' 那一行）');
  // 第 4 轮同样只有两块，长度不随轮次增长
  const r4 = await svc.feedbackTask({ cwd: CWD, id: r3.task.id, kind: 'feedback', feedback: '第三次反馈' });
  assert.equal(r4.task.text, '# 把滚动改成瞬时 反馈第 4 轮\n\n第三次反馈\n');
});

test('feedback：父正文没有 # 标题时退到首个非空行当原题（与面板 titleFromMd 同口径）', async () => {
  const { svc, id } = await seedTask('把滚动改成瞬时\n\n详细需求在后面。');
  const res = await svc.feedbackTask({ cwd: CWD, id, kind: 'feedback', feedback: '再改一次' });
  assert.equal(res.task.text, '# 把滚动改成瞬时 反馈第 2 轮\n\n再改一次\n');
});

test('feedback done 任务：总结不进正文（落在父行的 roundSummary，正文只留本轮反馈）', async () => {  const { svc, id } = await seedTask('# 原任务\n\n正文。');
  await svc.claimFirstPending(topicKeyFor(CWD), '测试领取'); // done 门禁要求先领取
  await svc.completeTask({ cwd: CWD, id, summary: '已把平滑滚动改成瞬时定位' });
  const res = await svc.feedbackTask({ cwd: CWD, id, kind: 'feedback', feedback: '还是卡顿' });
  assert.equal(res.task.text, '# 原任务 反馈第 2 轮\n\n还是卡顿\n');
  assert.ok(!res.task.text.includes('已把平滑滚动改成瞬时定位'), '总结不在正文，agent 按 rounds 段指引自查');
  assert.equal(res.before.roundSummary, '已把平滑滚动改成瞬时定位', '回执里仍带父轮总结');
});

test('feedbackHeading / feedbackBold 覆盖默认段名与加粗口径', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n正文。');
  const res = await svc.feedbackTask({
    cwd: CWD,
    id,
    kind: 'feedback',
    feedback: 'plain 意见',
    feedbackHeading: '## 反馈修改',
    feedbackBold: false,
  });
  assert.ok(res.task.text.includes('## 反馈修改\n\nplain 意见'));
  assert.ok(!res.task.text.includes('**plain 意见**'));
});

test('显式 text 仍整篇替换（带未保存编辑的回写口径不变）', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n旧正文。');
  const res = await svc.feedbackTask({
    cwd: CWD,
    id,
    kind: 'comment',
    quote: 'q',
    feedback: 'fb',
    text: '# 原任务\n\n面板拼好的整篇。',
  });
  assert.equal(res.task.text, '# 原任务\n\n面板拼好的整篇。');
  assert.ok(!res.task.text.includes('## 反馈修改'));
});

test('无 text 无 feedback：只翻状态不动正文（#74 口径不变）', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n正文。');
  const res = await svc.feedbackTask({ cwd: CWD, id, kind: 'feedback' });
  assert.equal(res.task.text, '# 原任务\n\n正文。');
  assert.equal(res.task.status, 'pending');
});

// ════ buildFeedbackText ════
test('buildFeedbackText：原正文 + 第1轮完成总结 + 第1轮验收反馈（callout 形态，顺序固定）', () => {
  const text = buildFeedbackText({
    base: '# 标题\n\n原正文',
    ackSummary: '上轮把平滑滚动改成瞬时定位',
    feedback: '选中行还是跳\n第二行也要改',
  });

  assert.equal(
    text,
    [
      '# 标题',
      '',
      '原正文',
      '',
      '> [!NOTE] 第 1 轮 · 完成总结',
      '> 上轮把平滑滚动改成瞬时定位',
      '',
      '> [!WARNING] 第 1 轮 · 验收反馈',
      '> **选中行还是跳**',
      '> **第二行也要改**',
      '',
    ].join('\n')
  );
  assert.ok(!text.includes(ACK_SUMMARY_HEADING), '旧段名不再新写');
});

test('buildFeedbackText：没有完成总结时只追加反馈 callout', () => {
  const text = buildFeedbackText({ base: '原正文', feedback: '要改这里' });
  assert.equal(text, '原正文\n\n> [!WARNING] 第 1 轮 · 验收反馈\n> **要改这里**\n');
  assert.ok(!text.includes(ACK_SUMMARY_HEADING));
  assert.ok(!text.includes('[!NOTE]'));
});

test('buildFeedbackText：反馈与总结都空 → 返回空串（调用方不带 text 字段）', () => {
  assert.equal(buildFeedbackText({ base: '', feedback: '', ackSummary: '' }), '');
});

test('buildFeedbackText：同一份总结不追加两遍（连点两次重做；反馈各归各轮）', () => {
  const first = buildFeedbackText({
    base: '原正文',
    ackSummary: '同一份总结',
    feedback: '第一次的反馈',
  });
  const second = buildFeedbackText({
    base: first.trim(),
    ackSummary: '同一份总结',
    feedback: '第二次的反馈',
  });

  assert.equal(second.match(/\[!NOTE\]/g).length, 1, '完成总结 callout 只有一份');
  assert.ok(second.includes('第一次的反馈'));
  assert.ok(second.includes('第二次的反馈'));
  assert.ok(second.includes('> [!WARNING] 第 2 轮 · 验收反馈'), '第二次反馈轮次号顺延');
});

test('buildFeedbackText：换了新总结就再追加一轮（历史保留，轮次号递增）', () => {
  const first = buildFeedbackText({
    base: '原正文',
    ackSummary: '第一轮总结',
    feedback: '第一轮反馈',
  });
  const second = buildFeedbackText({
    base: first.trim(),
    ackSummary: '第二轮总结',
    feedback: '第二轮反馈',
  });

  assert.equal(second.match(/\[!NOTE\]/g).length, 2);
  assert.ok(second.includes('> [!NOTE] 第 1 轮 · 完成总结'));
  assert.ok(second.includes('> [!NOTE] 第 2 轮 · 完成总结'));
  assert.ok(second.includes('第一轮总结'));
  assert.ok(second.includes('第二轮总结'));
});

test('buildFeedbackText：旧段名正文（历史格式）继续编号——新轮次接着旧轮数排', () => {
  const legacyBase = [
    '# 任务',
    '',
    '原正文',
    '',
    ACK_SUMMARY_HEADING,
    '',
    '旧第一轮总结',
    '',
    FEEDBACK_HEADING,
    '',
    '**旧第一轮反馈**',
    '',
    ACK_SUMMARY_HEADING,
    '',
    '旧第二轮总结',
    '',
    FEEDBACK_HEADING,
    '',
    '**旧第二轮反馈**',
  ].join('\n');
  const text = buildFeedbackText({
    base: legacyBase,
    ackSummary: '新总结',
    feedback: '新反馈',
  });
  assert.ok(text.includes('> [!NOTE] 第 3 轮 · 完成总结'), `旧 2 轮之后新轮次 = 第 3 轮：\n${text}`);
  assert.ok(text.includes('> [!WARNING] 第 3 轮 · 验收反馈'));
});

test('buildFeedbackText：普通「反馈修改」不追加总结、不加粗（沿用旧段名口径）', () => {
  const text = buildFeedbackText({
    base: '原正文',
    feedback: '改这里',
    feedbackHeading: PLAIN_FEEDBACK_HEADING,
    bold: false,
  });
  assert.equal(text, `原正文\n\n${PLAIN_FEEDBACK_HEADING}\n\n改这里\n`);
  assert.ok(!text.includes('[!'));
});

test('buildFeedbackText：没有原正文时也能拼出反馈 callout', () => {
  const text = buildFeedbackText({ feedback: '只有反馈' });
  assert.equal(text, '> [!WARNING] 第 1 轮 · 验收反馈\n> **只有反馈**\n');
});

test('boldFeedback：空行不加粗（`**` 会渲染成空的粗体行）', () => {
  assert.equal(boldFeedback('第一行\n\n第二行'), '**第一行**\n\n**第二行**');
});

