// localtask.search：主题任务的 SQL 搜索（关键字 + 最新排序 + 取前 N 条）。
//
// 钉住：① 默认最新优先（created_at desc / seq desc）；② 关键字命中正文与编号前缀；
// ③ total 是命中总数（未截断）；④ 返回全局 rowId（不是 seq），供 nxkv://task/<id> 使用。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'nx-kv-search-'));
process.env.NX_KV_HOME = join(dir, 'home');
process.env.NX_KV_DB = join(dir, 'nxkv.db');
process.env.NX_KV_LOCALTASK_STORE = join(dir, 'localtasks.json');
process.env.NX_KV_REPOS_STORE = join(dir, 'repos.json');

const { ACTIONS } = await import('../../src/runtime/registry.js');
const find = (id) => ACTIONS.find((a) => a.id === id);
const { closeDb } = await import('../../src/core/db/index.js');

const other = join(dir, 'other');
const main = join(dir, 'main');
mkdirSync(other, { recursive: true });
mkdirSync(main, { recursive: true });

// 先在另一个目录放 3 条任务 → 主主题的全局 rowId 会整体偏移，能和 seq 区分开
const add = find('localtask.add');
for (let i = 1; i <= 3; i++) {
  await add.run({ cwd: other, text: `# 旁路 ${i}` }, { transport: 'cli' });
}
for (let i = 1; i <= 25; i++) {
  await add.run({ cwd: main, text: `# 任务 ${i}\n\n正文关键词${i % 5}` }, { transport: 'cli' });
}

const search = (input) => find('localtask.search').run(input, { transport: 'cli' });

after(async () => {
  try { closeDb(); } catch { /* 已关 */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* 忽略 */ }
});

test('search：默认最新优先，total 是命中总数', async () => {
  const out = await search({ cwd: main, limit: 3 });
  assert.equal(out.total, 25);
  assert.deepEqual(out.tasks.map((t) => t.id), [25, 24, 23]);
  assert.equal(out.tasks[0].title, '任务 25');
  assert.equal(out.limit, 3);
});

test('search：全局 rowId 与主题内 seq 不同', async () => {
  const out = await search({ cwd: main, limit: 1 });
  const row = out.tasks[0];
  assert.equal(row.id, 25);
  assert.equal(row.rowId, 28, '前 3 条在 other 主题，主主题 rowId 整体 +3');
});

test('search：关键字命中正文，数字 token 命中编号前缀', async () => {
  const byBody = await search({ cwd: main, q: '关键词3', limit: 20 });
  assert.ok(byBody.total > 0);
  assert.ok(byBody.tasks.every((t) => t.id % 5 === 3), byBody.tasks.map((t) => t.id).join(','));

  const byId = await search({ cwd: main, q: '25', limit: 5 });
  assert.equal(byId.tasks[0].id, 25, '编号等值/前缀优先出现');
});

test('search：取前 N 条（不翻页）；queue 序按 seq 正序', async () => {
  const top = await search({ cwd: main, limit: 3 });
  assert.deepEqual(top.tasks.map((t) => t.id), [25, 24, 23]);

  const queue = await search({ cwd: main, sort: 'queue', limit: 3 });
  assert.deepEqual(queue.tasks.map((t) => t.id), [1, 2, 3]);
});

test('search：无命中返回空页，total=0', async () => {
  const out = await search({ cwd: main, q: '不存在的关键字zzz', limit: 10 });
  assert.equal(out.total, 0);
  assert.deepEqual(out.tasks, []);
});