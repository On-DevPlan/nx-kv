// 评论锚（P3）端到端：划选 → 采集锚 → 落进派生任务 ext → 解析回同一块。
//
// 走的是真链路（服务端仓储 + shared/blocks 的解析），只是把 HTTP 换成直接调用：
//   1. 任务正文写入 → 块索引（v26 写路径 reconcile）
//   2. 划选引文 → resolveAnchor（引文兜底路径）→ makeAnchor（面板采集口径）
//   3. deriveFeedback(kind=comment, anchor) → 派生任务 ext.ext_anchor
//   4. 断言：锚里的 blockId 真的在父正文的块索引里（不是编出来的身份）
//
// 隔离：库与 home 全指向临时目录（createTestStore），绝不碰用户真实 ~/.nx-kv。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

const store = await createTestStore();

const { ensureTopic } = await import('../../src/modules/localtask/infra/repo/topics.js');
const { insertTask, getTaskRow } = await import('../../src/modules/localtask/infra/repo/tasks.js');
const { listBodyBlocks } = await import('../../src/core/attachmentdb/blocks.js');
const { deriveFeedback } = await import('../../src/modules/localtask/lifecycle/feedback.js');
const { makeAnchor, resolveAnchor } = await import('../../src/shared/blocks/index.js');
const { liveBodyBlocks } = await import('../../src/shared/blocks/index.js');
const { getDb } = await import('../../src/core/db/index.js');
const { parseExt } = await import('../../src/modules/localtask/infra/repo/rows.js');

/** 建一条任务并返回 { topicId, seq, taskId }。 */
function makeTask(key, text) {
  const topic = ensureTopic(key, { cwd: 'D:/tmp/' + key });
  const t = insertTask(topic.id, { text });
  return { topicId: topic.id, seq: t.id, taskId: t.rowId };
}

test('评论锚：采集 → 落进派生任务 ext → 解析回父正文的同一块', async () => {
  const body = '# 任务\n\n第一段内容\n\n第二段里有一段引文在这里\n\n第三段';
  const t = makeTask('anchor-topic', body);

  // 1) 父正文写完 → 块索引已在（写路径 reconcile）
  const rows = listBodyBlocks(getDb(), 'task', String(t.taskId));
  assert.equal(rows.length, 3, '标题行剥掉，索引只管正文块');

  // 2) 面板采集口径：引文 → resolveAnchor（引文兜底）→ makeAnchor
  const quote = '引文在这里';
  const texts = liveBodyBlocks(body);
  const hit = resolveAnchor({ quote: { exact: quote } }, rows, texts);
  assert.equal(hit.state, 're-anchored', '引文应能找回所在块');
  assert.ok(hit.blockId, '必须解析出块 id');
  assert.equal(hit.seq, 1, '引文在第二块');

  const anchor = makeAnchor({
    blockId: hit.blockId,
    text: texts[hit.seq] || '',
    start: hit.range.start,
    end: hit.range.end,
    target: { kind: 'task', id: String(t.taskId) },
  });

  // 3) 派生评论任务，锚随评论落库
  const derived = await deriveFeedback({
    key: 'anchor-topic',
    id: t.seq,
    kind: 'comment',
    quote,
    feedback: '这里写得不对',
    anchor,
  });
  const childSeq = Number(derived?.id ?? derived?.task?.id ?? 0);
  assert.ok(childSeq > 0, '应派生出评论任务');
  assert.ok(String(derived?.task?.text || '').includes(quote), '引文仍留在评论正文里（人读的那份）');

  // 4) 派生任务的 ext.ext_anchor = 采集到的锚；且锚的 blockId 真的在父索引里
  const child = getTaskRow(t.topicId, childSeq, getDb());
  // 断言两处：JSON 投影（rowToTask 的 anchor 字段）与原始 ext（ext_anchor 键）
  const stored = child?.task?.anchor;
  const rawExt = parseExt(child?.row?.ext);
  assert.ok(stored, '派生任务的 JSON 投影必须带 anchor');
  assert.deepEqual(rawExt.ext_anchor, stored, '原始 ext.ext_anchor 与投影一致');
  assert.equal(stored.blockId, anchor.blockId);
  assert.equal(stored.quote.exact, quote);
  assert.equal(stored.target.id, String(t.taskId));

  const parentIds = new Set(rows.map((r) => r.blockId));
  assert.ok(parentIds.has(stored.blockId), '锚必须指向父正文里真实存在的块');

  // 5) 用落库的锚再解析一次 → 命中（anchored，不是靠引文兜底）
  const again = resolveAnchor(stored, rows, texts);
  assert.equal(again.state, 'anchored');
  assert.equal(again.seq, 1);
});

test('评论锚：没有锚时评论照常派生（quote-only 不受影响）', async () => {
  const t = makeTask('anchor-topic2', '# 任务\n\n只有一段');
  const derived = await deriveFeedback({
    key: 'anchor-topic2',
    id: t.seq,
    kind: 'comment',
    quote: '某段',
    feedback: '一点意见',
  });
  const childSeq = Number(derived?.id ?? derived?.task?.id ?? 0);
  assert.ok(childSeq > 0);
  const child = getTaskRow(t.topicId, childSeq, getDb());
  assert.equal(child?.task?.anchor, undefined, '没锚就不该凭空造一个');
});

test('整篇评论（无引文）：照常派生，正文不写「锚定」块（#380）', async () => {
  const t = makeTask('anchor-topic3', '# 任务\n\n只有一段');
  const derived = await deriveFeedback({
    key: 'anchor-topic3',
    id: t.seq,
    kind: 'comment',
    feedback: '整篇意见',
  });
  const childSeq = Number(derived?.id ?? derived?.task?.id ?? 0);
  assert.ok(childSeq > 0, '无引文也应派生评论任务');
  const child = getTaskRow(t.topicId, childSeq, getDb());
  const text = String(child?.task?.text || '');
  assert.ok(text.includes('整篇意见'), '评论正文必须在');
  assert.equal(text.includes('锚定'), false, '整篇评论不留锚定引文块');
  assert.equal(child?.task?.anchor, undefined, '整篇评论不造锚');
});

test('清场：关连接 + 删临时目录', () => {
  store.reset();
});
