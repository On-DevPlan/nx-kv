// 评论锚回填：给 P3 之前创建的存量划选评论（只有引文块、没有 ext_anchor）补锚。
//
// 覆盖四条路径：
//   1. 提取——`> 锚定：` / `> 锚定自「…」：` 引用块 → 候选引文行；
//   2. 补锚——父索引在 → resolveAnchor 引文兜底 → ext.ext_anchor 落库，且幂等；
//   3. 补索引——父任务缺 body_blocks（v26 前存量）→ 先发号补建再补锚；
//   4. 漂移——引文在父正文里已找不到 → 跳过不写（宁可少标，不标错）。
//
// 隔离：库与 home 全指向临时目录（createTestStore），绝不碰用户真实 ~/.nx-kv。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

const store = await createTestStore();

const { ensureTopic } = await import('../../src/modules/localtask/infra/repo/topics.js');
const { insertTask, updateTask, getTaskRow } = await import('../../src/modules/localtask/infra/repo/tasks.js');
const { listBodyBlocks, clearBodyBlocks } = await import('../../src/core/attachmentdb/blocks.js');
const { deriveFeedback } = await import('../../src/modules/localtask/lifecycle/feedback.js');
const { backfillCommentAnchors, extractQuoteLines } = await import(
  '../../src/modules/localtask/lifecycle/anchor-backfill.js'
);
const { getDb } = await import('../../src/core/db/index.js');
const { tx } = await import('../../src/core/db/tx.js');

/** 建父任务 + 一条 quote-only 旧评论（服务端拼装正文，锚缺位），返回句柄。 */
async function makeLegacyComment(key, parentBody, quote) {
  const topic = ensureTopic(key, { cwd: 'D:/tmp/' + key });
  const t = insertTask(topic.id, { text: parentBody });
  const derived = await deriveFeedback({
    key,
    id: t.id,
    kind: 'comment',
    quote,
    feedback: '一条旧评论',
    // 不带 anchor——正是回填要补的那批
  });
  const childSeq = Number(derived?.id ?? derived?.task?.id ?? 0);
  return { key, topicId: topic.id, parentSeq: t.id, parentTaskId: t.rowId, childSeq };
}

test('extractQuoteLines：两种标记、多引文、跳过空行与 callout 块', () => {
  const body = [
    '# 评论',
    '',
    '> [!NOTE] 第 1 轮 · 完成总结',
    '> 这个 callout 不算引文',
    '',
    '> 锚定自「某任务」：',
    '> 引文甲',
    '> 引文乙',
    '',
    '> 锚定：',
    '> 引文丙',
    '',
    '正文段',
  ].join('\n');
  assert.deepEqual(extractQuoteLines(body), ['引文甲', '引文乙', '引文丙']);
  assert.deepEqual(extractQuoteLines('没有引用块'), []);
});

test('回填补锚：父索引在 → ext_anchor 落库且指向父索引真实块；再跑幂等', async () => {
  const parentBody = '# 任务\n\n第一段内容\n\n第二段里有一段引文在这里\n\n第三段';
  const h = await makeLegacyComment('bkf-topic', parentBody, '引文在这里');

  const before = getTaskRow(h.topicId, h.childSeq, getDb());
  assert.equal(before?.task?.anchor, undefined, '前置：旧评论无锚');

  const r1 = backfillCommentAnchors();
  const mine = r1.details.find((d) => d.key === 'bkf-topic' && d.comment === h.childSeq);
  assert.equal(mine?.state, 'anchored', `应补锚成功：${JSON.stringify(r1)}`);
  assert.ok(r1.anchored >= 1);

  const child = getTaskRow(h.topicId, h.childSeq, getDb());
  const anchor = child?.task?.anchor;
  assert.ok(anchor, '锚已落库');
  assert.equal(anchor.target.id, String(h.parentTaskId));
  const parentIds = new Set(listBodyBlocks(getDb(), 'task', String(h.parentTaskId)).map((b) => b.blockId));
  assert.ok(parentIds.has(anchor.blockId), '锚的 blockId 必须在父索引里');
  assert.equal(anchor.quote.exact, '引文在这里');

  // 幂等：已补过锚的评论不再进扫描
  const r2 = backfillCommentAnchors();
  assert.ok(!r2.details.some((d) => d.key === 'bkf-topic' && d.comment === h.childSeq), '第二轮不应再扫到这条');
});

test('回填补索引：父任务 body_blocks 被清（模拟 v26 前存量）→ 先发号补建再补锚', async () => {
  const parentBody = '# 任务\n\n甲段文字\n\n乙段里藏着要引的话\n\n丙段';
  const h = await makeLegacyComment('bkf-topic2', parentBody, '藏着要引的话');

  // 模拟 v26 无回填的存量：清掉父任务索引行
  tx((conn) => clearBodyBlocks(conn, 'task', String(h.parentTaskId)));
  assert.equal(listBodyBlocks(getDb(), 'task', String(h.parentTaskId)).length, 0);

  const r = backfillCommentAnchors();
  const mine = r.details.find((d) => d.key === h.key && d.comment === h.childSeq);
  assert.equal(mine?.state, 'anchored', `缺索引也应补锚成功：${JSON.stringify(r)}`);

  // 索引已补建（发号后落盘），锚指向其中真实块
  const rebuilt = listBodyBlocks(getDb(), 'task', String(h.parentTaskId));
  assert.ok(rebuilt.length >= 3, '父索引已补建');
  const child = getTaskRow(h.topicId, h.childSeq, getDb());
  const ids = new Set(rebuilt.map((b) => b.blockId));
  assert.ok(ids.has(child?.task?.anchor?.blockId), '锚指向补建索引里的真实块');
});

test('回填漂移：引文在父正文里已改掉 → 跳过不写', async () => {
  const h = await makeLegacyComment('bkf-topic3', '# 任务\n\n原文里的话还没改', '原文里的话');
  updateTask(h.topicId, h.parentSeq, { text: '# 任务\n\n正文被大改过了' });

  const r = backfillCommentAnchors();
  const mine = r.details.find((d) => d.key === h.key && d.comment === h.childSeq);
  assert.equal(mine?.state, 'drifted');
  const child = getTaskRow(h.topicId, h.childSeq, getDb());
  assert.equal(child?.task?.anchor, undefined, '漂移不写锚');
});

test('回填无引文：正文没有锚定引用块 → 跳过', async () => {
  const h = await makeLegacyComment('bkf-topic4', '# 任务\n\n正常正文', '');
  const r = backfillCommentAnchors();
  const mine = r.details.find((d) => d.key === h.key && d.comment === h.childSeq);
  assert.ok(!mine || mine.state === 'no-quote', '无引文的评论不产锚');
});

test('localtask.blocks 读端点：存量正文缺索引 → 惰性补建', async () => {
  const topic = ensureTopic('blk-lazy', { cwd: 'D:/tmp/blk-lazy' });
  const t = insertTask(topic.id, { text: '# 任务\n\n第一段\n\n第二段' });
  tx((conn) => clearBodyBlocks(conn, 'task', String(t.rowId)));
  assert.equal(listBodyBlocks(getDb(), 'task', String(t.rowId)).length, 0);

  const { container } = await import('../../src/runtime/container.js');
  const { LocaltaskBlocksAction } = await import('../../src/modules/localtask/actions/localtask-blocks.js');
  const d = await new LocaltaskBlocksAction(container).run({ key: 'blk-lazy', id: t.id });

  assert.equal(d.taskId, Number(t.rowId));
  // liveBodyBlocks 不收首个 H1（它是任务标题），所以「第一段 / 第二段」两块；
  // 索引行只有 seq / blockId / hash / excerpt，没有 text
  assert.deepEqual(d.blocks.map((b) => b.excerpt), ['第一段', '第二段'], '读端点已补建块索引');
  assert.equal(listBodyBlocks(getDb(), 'task', String(t.rowId)).length, d.blocks.length);
});

test('清场：关连接 + 删临时目录', () => {
  store.reset();
});
