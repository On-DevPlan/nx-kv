// board.workspace（#212）：组 → VSCode 多根工作区文件。
//
// 钉的语义：
//   - folders = 组成员的**本地路径**（顺带 name）；占位成员（本机没登记）不进文件、
//     但会在 missing 里报出来——绝不编造路径；
//   - includeRefs = 组级参考仓库 + 成员各自绑定的参考仓库，按路径去重；
//   - fileName 去掉 Windows 非法字符；content 就是可直接落盘的 JSON 全文。
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as repos from '../../src/modules/repos/service.js';
import * as boards from '../../src/modules/repos/boards.js';
import * as ref from '../../src/modules/repos/ref.js';
import { closeDb } from '../../src/core/db/index.js';

let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'nx-kv-ws-'));
  process.env.NX_KV_REPOS_STORE = join(dir, 'repos.json');
  process.env.NX_KV_DOCS_DIR = join(dir, 'docs');
});

test.after?.(() => {
  try { closeDb(); } catch { /* 尚未打开 */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* 忽略 */ }
});

async function seed() {
  const devA = await repos.addRepo({ path: join(dir, 'alpha'), name: 'alpha', key: 'local/alpha' });
  const devB = await repos.addRepo({ path: join(dir, 'beta'), name: 'beta', key: 'local/beta' });
  const refBoard = await repos.addRepo({ path: join(dir, 'ref-board'), name: 'ref-board', type: 'ref', key: 'local/ref-board' });
  const refRepo = await repos.addRepo({ path: join(dir, 'ref-repo'), name: 'ref-repo', type: 'ref', key: 'local/ref-repo' });
  const board = await boards.createBoard({ name: '前端/组: A', desc: '工作区导出用例' });
  await boards.assignRepo({ id: devA.id, board: board.id });
  await boards.assignRepo({ id: devB.id, board: board.id });
  // 占位成员：本地没有这条登记（只有 key）——不该被编造路径
  await boards.assignRepo({ key: 'github.com/ghost/missing', board: board.id });
  // 组级参考 + 成员级参考
  await ref.bindTarget({ id: refBoard.id, board: board.id });
  await ref.bindTarget({ id: refRepo.id, repo: devA.id });
  return { board: board.id, devA, devB, refBoard, refRepo };
}

test('基础导出：只带成员路径；占位成员进 missing、不编造路径；文件名去非法字符', async () => {
  const { board } = await seed();
  const r = await boards.exportBoardWorkspace(board);
  assert.equal(r.includeRefs, false);
  assert.deepEqual(r.folders.map((f) => f.name), ['alpha', 'beta']);
  assert.ok(r.folders.every((f) => f.path.startsWith(dir)));
  assert.equal(r.refFolders.length, 0, '没开 includeRefs 不该带参考仓库');
  assert.equal(r.missing.length, 1);
  assert.equal(r.missing[0].key, 'github.com/ghost/missing');
  assert.equal(r.fileName, '前端_组_ A.code-workspace');
  const doc = JSON.parse(r.content);
  assert.deepEqual(doc.folders.map((f) => f.name), ['alpha', 'beta']);
  assert.ok(!r.content.includes('ghost'), '占位成员不该出现在文件里');
});

test('includeRefs：组级 + 成员级参考仓库都带上，按路径去重', async () => {
  const { board, devA, refBoard } = await seed();
  // 同一个参考仓库同时挂组和成员：只出现一次
  await ref.bindTarget({ id: refBoard.id, repo: devA.id });
  const r = await boards.exportBoardWorkspace(board, { includeRefs: true });
  assert.equal(r.includeRefs, true);
  assert.deepEqual(r.refFolders.map((f) => f.name).sort(), ['ref-board', 'ref-repo']);
  const doc = JSON.parse(r.content);
  const paths = doc.folders.map((f) => f.path.toLowerCase());
  assert.equal(new Set(paths).size, paths.length, '路径必须去重');
  assert.equal(doc.folders.length, 4);
});

test('CLI 形态的 include-refs 走同一个归一（"1" / true 都认）', async () => {
  const { board } = await seed();
  const a = await boards.exportBoardWorkspace(board, { includeRefs: '1' });
  const b = await boards.exportBoardWorkspace(board, { includeRefs: true });
  assert.equal(a.includeRefs, true);
  assert.equal(b.includeRefs, true);
  assert.deepEqual(a.refFolders, b.refFolders);
});
