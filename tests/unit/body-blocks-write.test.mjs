// 块索引的**写路径**：正文一改，索引就在同一事务里重算——
//
//   · 任务正文（tasks.body）改 → 块索引跟着改，且**老块 ID 不变**；
//   · 文档正文（ref_bodies.body）改 → 同上；
//   · 谁改都行（面板 / CLI / agent 都走这两个仓储入口）——ID 跟内容走不跟位置走。
//
// 隔离：库与 home 全指向临时目录（createTestStore），绝不碰用户真实 ~/.nx-kv。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

const store = await createTestStore();

const { ensureTopic } = await import('../../src/modules/localtask/infra/repo/topics.js');
const { insertTask, updateTask } = await import('../../src/modules/localtask/infra/repo/tasks.js');
const { listBodyBlocks } = await import('../../src/core/attachmentdb/blocks.js');
const { writeOwnDoc } = await import('../../src/modules/docs/store.js');
const { ensureDocRef } = await import('../../src/core/attachmentdb.js');
const { tx } = await import('../../src/core/db/tx.js');
const { getDb } = await import('../../src/core/db/index.js');

const rowsOf = (kind, id) => listBodyBlocks(getDb(), kind, String(id));
const idByExcerpt = (rows, text) => rows.find((r) => r.excerpt === text)?.blockId;

test('任务入库即建块索引（标题行剥掉，索引只管正文块）', () => {
  const topic = ensureTopic('blk-topic', { cwd: 'D:/tmp/blk' });
  const t = insertTask(topic.id, { text: '# 任务\n\n第一段\n\n第二段' });
  const rows = rowsOf('task', t.rowId);
  assert.equal(rows.length, 2, '标题行归标题栏，不进块索引');
  assert.equal(idByExcerpt(rows, '第一段'), rows[0].blockId);
  assert.match(rows[0].blockId, /^[0-9a-f]{16}$/);
});

test('任务正文改动：老块 ID 不变，插入的新块拿新 ID', () => {
  const topic = ensureTopic('blk-topic2', { cwd: 'D:/tmp/blk2' });
  const t = insertTask(topic.id, { text: '# 任务\n\n第一段\n\n第二段' });
  const before = rowsOf('task', t.rowId);

  updateTask(topic.id, t.id, { text: '# 任务\n\n第一段\n\n插入段\n\n第二段' });
  const after = rowsOf('task', t.rowId);

  assert.equal(after.length, 3);
  assert.equal(idByExcerpt(after, '第一段'), idByExcerpt(before, '第一段'), '第一段的 ID 必须不变');
  assert.equal(idByExcerpt(after, '第二段'), idByExcerpt(before, '第二段'), '第二段的 ID 必须不变');
  assert.notEqual(idByExcerpt(after, '插入段'), idByExcerpt(before, '第一段'), '新块是新 ID');
});

test('任务正文整体重写：块 ID 换新（那块已经不是那块了）', () => {
  const topic = ensureTopic('blk-topic3', { cwd: 'D:/tmp/blk3' });
  const t = insertTask(topic.id, { text: '# 任务\n\n第一段内容说明' });
  const before = rowsOf('task', t.rowId);

  updateTask(topic.id, t.id, { text: '# 任务\n\n完全不同的另一段文字' });
  const after = rowsOf('task', t.rowId);

  assert.notEqual(after[0].blockId, before[0].blockId);
});

test('文档正文写入同样建索引，改动后老块 ID 不变', () => {
  const refId = tx((conn) => ensureDocRef(conn, { ref: 'ref_blktest000001' }));
  assert.ok(refId, 'ref 必须建成');

  writeOwnDoc(refId, '# 文档\n\n甲段\n\n乙段');
  const before = rowsOf('ref', refId);
  assert.equal(before.length, 2);

  writeOwnDoc(refId, '# 文档\n\n甲段\n\n丙段\n\n乙段');
  const after = rowsOf('ref', refId);
  assert.equal(after.length, 3);
  assert.equal(idByExcerpt(after, '甲段'), idByExcerpt(before, '甲段'));
  assert.equal(idByExcerpt(after, '乙段'), idByExcerpt(before, '乙段'));
});

test('文档正文清空 → 内容块行消失，只剩空块占位（索引与分段严格 1:1）', () => {
  const refId = tx((conn) => ensureDocRef(conn, { ref: 'ref_blktest000002' }));
  writeOwnDoc(refId, '# 文档\n\n甲段');
  assert.equal(rowsOf('ref', refId).length, 1);
  writeOwnDoc(refId, '');
  const after = rowsOf('ref', refId);
  assert.equal(after.length, 1, '空正文的分段约定是 [\'\']（编辑器留一个空块），索引跟着分段走');
  assert.ok(!idByExcerpt(after, '甲段'), '内容块行必须消失');
});

test('文档删除 → 索引行同事务清掉（body_blocks 无 FK，硬删要显式清）', async () => {
  const { removeOwnDoc } = await import('../../src/modules/docs/store.js');
  const refId = tx((conn) => ensureDocRef(conn, { ref: 'ref_blktest000003' }));
  writeOwnDoc(refId, '# 文档\n\n甲段\n\n乙段');
  assert.equal(rowsOf('ref', refId).length, 2);
  await removeOwnDoc(refId);
  assert.equal(rowsOf('ref', refId).length, 0);
});

test('清场：关连接 + 删临时目录', () => {
  store.reset();
});
