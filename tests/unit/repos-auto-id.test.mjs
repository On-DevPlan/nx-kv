// #299 回归：仓库行的本机主键（ext.ext_legacy_id）不能有空格。
//
// 场景：队列登记在没有对应仓库的目录上时，localtask 侧会自动补一行 repo
// （ensureTopic → resolveRepoKey）。这一行的主键以前没写（ext 落的是 '{}'），
// 面板拿到的 id 是空串 → 「删除登记」变成 DELETE /api/repos/ → 路由匹配不上，
// 用户只看到「接口不存在」，行永远删不掉。
//
// 两件事各自钉一条：
//   1. 自动登记路径现在会写主键（写入方修复）；
//   2. 历史空格由 v22 的 backfillRepoIds 补上，且可重复执行（迁移修复）。
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'nx-kv-repo-id-'));
process.env.NX_KV_LOCALTASK_STORE = join(tmp, 'store.json');
process.env.NX_KV_REPOS_STORE = join(tmp, 'repos.json');
process.env.NX_KV_DOCS_DIR = join(tmp, 'docs');
process.env.NX_KV_DB = join(tmp, 'nxkv.db');

const localtask = await import('../../src/modules/localtask/service.js');
const reposService = await import('../../src/modules/repos/service.js');
const repoLayer = (await import('../../src/modules/repos/repo/index.js')).default;
const { closeDb } = await import('../../src/core/db/index.js');
const { backfillRepoIds } = await import('../../src/core/db/migrations/v22-data.js');

const CWD = join(tmp, 'auto-registered');

beforeEach(() => {
  localtask.resetLocaltaskStore();
});

after(() => {
  try { closeDb(); } catch { /* 尚未打开 */ }
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* 忽略 */ }
});

test('#299 队列自动登记的仓库行带本机主键（r_xxx）', async () => {
  await localtask.addTask({ cwd: CWD, text: '在一个没有登记仓库的目录上开队列' });
  const rows = await reposService.listRepos();
  const row = rows.find((r) => r.path === CWD);
  assert.ok(row, '自动登记出了仓库行');
  assert.match(String(row.id), /^r_/, '自动登记行也必须带 r_ 前缀的本机主键');
  assert.equal(row.type, 'dev', '自动登记按开发仓库语义（ext_legacy_type）');
});

test('#299 v22 回填：缺主键的历史行补上 id，且可重复执行', async () => {
  // 造一行「旧写入方」留下的空格（ext 只有 '{}'／干脆没有主键）
  repoLayer.txw((conn) => {
    conn.run(
      `INSERT INTO repos (key, type, name, description, path, remote, sort_order, ext, state, version,
                          deleted_at, created_at, updated_at)
       VALUES (:key, 'repo', 'legacy', '', :path, '', 999, '{}', '', 0, NULL, 1, 1)`,
      { key: 'local/legacy-auto', path: join(tmp, 'legacy-auto') },
    );
    conn.run(
      `INSERT INTO repos (key, type, name, description, path, remote, sort_order, ext, state, version,
                          deleted_at, created_at, updated_at)
       VALUES (:key, 'group', 'legacy-group', '', '', '', 1000, '{}', '', 0, NULL, 1, 1)`,
      { key: 'group/legacy-group' },
    );
  });

  const first = repoLayer.txw((conn) => backfillRepoIds(conn));
  assert.equal(first.repos, 1, '补了一条 repo 行');
  assert.equal(first.groups, 1, '补了一条 group 行');

  const back = repoLayer.txw((conn) =>
    conn.all("SELECT key, type, ext FROM repos WHERE key IN ('local/legacy-auto', 'group/legacy-group')"),
  );
  const repoRow = back.find((r) => r.key === 'local/legacy-auto');
  const groupRow = back.find((r) => r.key === 'group/legacy-group');
  const repoExt = JSON.parse(repoRow.ext);
  const groupExt = JSON.parse(groupRow.ext);
  assert.match(repoExt.ext_legacy_id, /^r_/, 'repo 行补 r_ 主键');
  assert.equal(repoExt.ext_legacy_type, 'dev', 'repo 行补 dev 语义');
  assert.match(groupExt.ext_legacy_id, /^b_/, 'group 行补 b_ 主键');

  // 幂等：再跑一次什么都不改（否则每次启动都会换主键）
  const second = repoLayer.txw((conn) => backfillRepoIds(conn));
  assert.deepEqual(second, { repos: 0, groups: 0, skipped: 0 }, '重复执行零改动');

  // 补出来的主键真的能定位（面板「删除 / 编辑」走的就是它）
  const got = await reposService.getRepo(repoExt.ext_legacy_id);
  assert.equal(got.key, 'local/legacy-auto', '主键 → 行');
});
