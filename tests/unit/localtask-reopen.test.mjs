// 反馈信封重构后的 reopen 契约（原 localtask-reopen + reopen-compose 两个测试合并）。
//
// 新口径：正文 = 标题（本轮反馈首句）→ 锚定 → 本轮反馈 → 父任务引用行。
// 历史不再拷进正文；交付时由 expandFeedbackChain 把引用行展开成
// `<nxkv.plugin.feedback>…</nxkv.plugin.feedback>` 块。
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { topicKeyFor } from '../../src/modules/localtask/paths.js';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb } from '../../src/core/db/index.js';
import { parseFeedbackRef, feedbackRefsIn } from '../../src/shared/feedback/envelope.js';
import { expandFeedbackChain } from '../../src/modules/localtask/lifecycle/feedback-chain.js';

let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'nx-kv-reopen-compose-'));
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

const CWD = join(tmpdir(), 'nx-kv-reopen-compose-proj');

async function seedTask(text) {
  const svc = await import('../../src/modules/localtask/service.js');
  mkdirSync(CWD, { recursive: true });
  const { task } = await svc.addTask({ cwd: CWD, text });
  return { svc, id: task.id };
}

test('comment：正文 = 本轮批注在前 + 锚定 + 父任务引用（不再追加旧段名）', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n第一段。\n\n第二段。');
  const res = await svc.reopenTask({
    cwd: CWD,
    id,
    kind: 'comment',
    quote: '第一段。',
    feedback: '这里写得不对',
  });
  assert.equal(res.status, 'ok');
  assert.equal(res.task.status, 'pending');
  assert.equal(
    res.task.text,
    [
      '# 这里写得不对',
      '',
      '> 锚定：',
      '> 第一段。',
      '',
      '这里写得不对',
      '',
      `<nxkv.plugin.feedback task="${id}" round="2" kind="comment"/>`,
      '',
    ].join('\n'),
  );
  assert.ok(!res.task.text.includes('## 反馈修改'), '旧段名不再新写');
  assert.ok(!res.task.text.includes('第一段。\n\n第二段。'), '父正文不再被拷进新正文');
  // T04：链 = task_links（type=comment）；#172 原则——评论是旁支批注，父任务保持活着
  assert.equal(res.parentId, id);
  const parent = await svc.getTask({ cwd: CWD, id });
  assert.equal(parent.status, 'pending', '评论不取消原任务（#172）');
  assert.ok(!parent.supersededBy, '原任务没有被取代');
});

test('comment 二次评论：两条**并行**旁支（都挂原任务下，各自独立且都活着，#177）', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n正文。');
  const first = await svc.reopenTask({ cwd: CWD, id, kind: 'comment', feedback: '第一条评论' });
  const second = await svc.reopenTask({ cwd: CWD, id, kind: 'comment', feedback: '第二条评论' });
  assert.notEqual(second.id, first.id, '两个不同节点');
  assert.ok(first.task.text.includes('第一条评论'));
  assert.ok(!first.task.text.includes('第二条评论'), '第一条不含第二条');
  assert.ok(second.task.text.includes('第二条评论'));
  const firstTask = await svc.getTask({ cwd: CWD, id: first.id });
  assert.equal(firstTask.status, 'pending', '第一条评论任务不被取消（并行旁支）');
  assert.equal(second.task.status, 'pending');
  const parent = await svc.getTask({ cwd: CWD, id });
  assert.equal(parent.status, 'pending', '原任务保持');
  const chain = await svc.taskChain({ cwd: CWD, id });
  const kidIds = (chain.tree.children || []).map((c) => Number(c.id));
  assert.ok(kidIds.includes(Number(first.id)) && kidIds.includes(Number(second.id)), '两评论是同级子节点');
});

test('reopen：反馈逐字保留（不再逐行加粗），引用行带轮次与 kind', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n正文。');
  const res = await svc.reopenTask({ cwd: CWD, id, kind: 'reopen', feedback: '重做意见\n第二行' });
  assert.equal(
    res.task.text,
    ['# 重做意见', '', '重做意见', '第二行', '', `<nxkv.plugin.feedback task="${id}" round="2" kind="reopen"/>`, ''].join('\n'),
  );
  assert.ok(!res.task.text.includes('**'), '反馈不再被自动加粗');
  assert.ok(!res.task.text.includes('[!WARNING]'), '不再写 callout');
  const ref = parseFeedbackRef(feedbackRefsIn(res.task.text).length ? res.task.text.split('\n').find((l) => l.includes('nxkv.plugin.feedback')) : '');
  assert.equal(ref.task, String(id));
  assert.equal(ref.round, 2);
  assert.equal(ref.kind, 'reopen');
});

test('reopen done 任务：正文不含总结，交付展开时才带出（存储与交付同一份）', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n正文。');
  await svc.claimFirstPending(topicKeyFor(CWD), '测试领取');
  await svc.completeTask({ cwd: CWD, id, summary: '已把平滑滚动改成瞬时定位' });
  const res = await svc.reopenTask({ cwd: CWD, id, kind: 'reopen', feedback: '还是卡顿' });
  assert.ok(!res.task.text.includes('已把平滑滚动改成瞬时定位'), '总结不进正文（靠父任务引用）');
  assert.ok(res.task.text.includes(`task="${id}"`));

  const delivered = expandFeedbackChain(res.task.text, topicKeyFor(CWD));
  assert.ok(delivered.includes('<nxkv.plugin.feedback'), '交付形态展开成块');
  assert.ok(delivered.includes('父任务 #'), '块里带父任务号');
  assert.ok(delivered.includes('完成总结：已把平滑滚动改成瞬时定位'), '块里带上一轮完成总结');
  assert.ok(delivered.includes('localtask show --id'), '全文靠 show 取，不内联');
  assert.ok(!delivered.includes('</nxkv.plugin.feedback>\n\n<nxkv.plugin.feedback'), '只展开一跳');
});

test('feedbackHeading / feedbackBold 已废弃：不再产生旧段名，也不改变加粗', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n正文。');
  const res = await svc.reopenTask({
    cwd: CWD,
    id,
    kind: 'reopen',
    feedback: 'plain 意见',
    feedbackHeading: '## 反馈修改',
    feedbackBold: false,
  });
  assert.ok(!res.task.text.includes('## 反馈修改'));
  assert.ok(res.task.text.includes('plain 意见'));
});

test('显式 text：原样收下，只补引用行（链不能断）', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n旧正文。');
  const res = await svc.reopenTask({
    cwd: CWD,
    id,
    kind: 'comment',
    quote: 'q',
    feedback: 'fb',
    text: '# 原任务\n\n面板拼好的整篇。',
  });
  assert.ok(res.task.text.startsWith('# 原任务\n\n面板拼好的整篇。'));
  assert.equal(feedbackRefsIn(res.task.text).length, 1, '补了一条引用行');
  assert.equal(feedbackRefsIn(res.task.text)[0].task, String(id));
});

test('无 text 无 feedback：标题取父任务标题，仍写引用行（只重开不改正文）', async () => {
  const { svc, id } = await seedTask('# 原任务\n\n正文。');
  const res = await svc.reopenTask({ cwd: CWD, id, kind: 'reopen' });
  assert.ok(res.task.text.startsWith('# 原任务'), `标题应取父任务标题：\n${res.task.text}`);
  assert.ok(res.task.text.includes('按上一条任务的正文执行'));
  assert.ok(res.task.text.includes(`task="${id}"`));
  assert.equal(res.task.status, 'pending');
});

test('expandFeedbackChain：无引用行的正文原样返回（首轮任务零影响）', () => {
  const text = '# 单轮任务\n\n正文。';
  assert.equal(expandFeedbackChain(text, topicKeyFor(CWD)), text);
  assert.equal(expandFeedbackChain('', 'k'), '');
});
