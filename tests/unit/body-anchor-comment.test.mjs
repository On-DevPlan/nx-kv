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
const { isAnchorQuote } = await import('../../src/shared/links/primitives.js');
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

test('评论锚：跨段划选不再丢锚——锚到首块一段，按引文搜块则会漂移', async () => {
  const body = '# 任务\n\n第一段开头，后面这句被划到\n\n第二块内容\n\n第三块';
  const t = makeTask('anchor-multi', body);
  const texts = liveBodyBlocks(body);
  const rows = listBodyBlocks(getDb(), 'task', String(t.taskId));

  // 面板 selectionAnchor 的口径：跨块选区取**落点所在块**的那一截（这里 = 块 0 尾段）
  const first = texts[0];
  const exact = '后面这句被划到';
  const at = first.indexOf(exact);
  assert.ok(at >= 0);
  const anchor = makeAnchor({
    blockId: rows[0].blockId,
    text: first,
    start: at,
    end: at + exact.length,
    target: { kind: 'task', id: String(t.taskId) },
  });

  // 旧路径（把整段跨块引文丢给 resolveAnchor）在分块正文里搜不到 —— 锚就是这么丢的
  const multiQuote = `${exact}\n第二块内容`;
  assert.equal(resolveAnchor({ quote: { exact: multiQuote } }, rows, texts).state, 'drifted');

  // 新路径：块内锚 → 命中首块，range 精确
  const hit = resolveAnchor(anchor, rows, texts);
  assert.equal(hit.state, 'anchored');
  assert.equal(hit.seq, 0);
  assert.deepEqual(hit.range, { start: at, end: at + exact.length });

  // 锚随评论落库（评论正文里仍是整段引文，锚只管定位）
  const derived = await deriveFeedback({
    key: 'anchor-multi', id: t.seq, kind: 'comment', quote: multiQuote, feedback: '这段要改', anchor,
  });
  const childSeq = Number(derived?.id ?? derived?.task?.id ?? 0);
  const child = getTaskRow(t.topicId, childSeq, getDb());
  assert.equal(child?.task?.anchor?.blockId, rows[0].blockId);
  assert.equal(child?.task?.anchor?.quote?.exact, exact);
});

test('isAnchorQuote：识别评论正文的锚定引用块（PM textContent 无 > 前缀）', () => {
  assert.equal(isAnchorQuote('锚定：原文一句'), true);
  assert.equal(isAnchorQuote('锚定：\n原文一句'), true);
  assert.equal(isAnchorQuote('锚定自「某任务」：旧格式引文'), true);
  assert.equal(isAnchorQuote('  锚定   : 全角/半角冒号都认'), true);
  assert.equal(isAnchorQuote('普通的引用：不是锚'), false);
  assert.equal(isAnchorQuote('上一句提到锚定：但不在开头'), false);
  assert.equal(isAnchorQuote(''), false);
});

test('清场：关连接 + 删临时目录', () => {
  store.reset();
});
