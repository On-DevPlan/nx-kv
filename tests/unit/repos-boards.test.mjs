// 看板 service（modules/repos/boards.js）的单元测试：
// 建板 / 改删 / 移卡（含 before 插位与未分组回退）/ 删除联动 / 导入导出闭环。
// 存储走 NX_KV_REPOS_STORE 指到的临时文件（storePathFromEnv 读时求值，测试内自设）。
//
// **来历**：原本是 nx-rh 的 tests/unit/boards.test.mjs，2026-10-23 随仓库模块
// 一起迁到 nx-kv（远程清单 topic=goal 的 #72）——代码搬了，测试也得跟着搬。
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as repos from '../../src/modules/repos/service.js';
import repo from '../../src/modules/repos/repo/index.js';
import * as boards from '../../src/modules/repos/boards.js';
import * as transfer from '../../src/modules/repos/transfer.js';
import * as store from '../../src/modules/docs/store.js';
import { getDoc } from '../../src/modules/docs/service.js';
import { closeDb } from '../../src/core/db/index.js';  // T05：库化后测试清理要先关连接（Windows rmSync 否则 EBUSY）

let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'nx-kv-boards-'));
  process.env.NX_KV_REPOS_STORE = join(dir, 'repos.json');
  // docs 树也必须隔离：本文件的用例会经 repos/boards 写「项目介绍 / 组介绍」，
  // 不设它就会落到真实 ~/.nx-kv/docs（docsRoot() 回落 APP_DIR/docs）。
  process.env.NX_KV_DOCS_DIR = join(dir, 'docs');
});

test.after?.(() => {
  try { closeDb(); } catch { /* 尚未打开 */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* 忽略 */ }
});

async function seed() {
  const a = await repos.addRepo({ path: join(dir, 'alpha'), name: 'alpha', key: 'local/alpha', desc: '第一个' });
  const b = await repos.addRepo({ path: join(dir, 'beta'), name: 'beta', key: 'local/beta', desc: '第二个' });
  const c = await repos.addRepo({ path: join(dir, 'gamma'), name: 'gamma', key: 'local/gamma', desc: '第三个' });
  // 看板成员按 **key** 存（key = 仓库身份，跨机稳定），id 只是本机行主键。
  // 断言与插位一律用 key。
  return { a: a.id, b: b.id, c: c.id, ak: a.key, bk: b.key, ck: c.key };
}

test('建板与清单：成员按 repoIds 有序，不在板的仓库 = 未分组', async () => {
  const { a, b } = await seed();
  const board = await boards.createBoard({ name: '前端', desc: '界面项目' });
  await boards.assignRepo({ id: a, board: board.id });
  await boards.assignRepo({ id: b, board: board.id });
  const d = await boards.listBoards();
  assert.equal(d.boards.length, 1);
  assert.deepEqual(d.boards[0].repos.map((r) => r.name), ['alpha', 'beta']);
  assert.deepEqual(d.unassigned.map((r) => r.name), ['gamma']);
  // 卡片投影带 path / desc（CLI「快速判断 repo 和 desc」的数据面）
  assert.equal(d.boards[0].repos[0].desc, '第一个');
  assert.ok(d.boards[0].repos[0].path);
  assert.ok(a && b);
});

test('聚合：加入看板不动其他板——一个仓库可同时在多个主题', async () => {
  const { a, b } = await seed();
  const b1 = await boards.createBoard({ name: '常用' });
  const b2 = await boards.createBoard({ name: '远程打字' });
  await boards.assignRepo({ id: a, board: b1.id }); // alpha 在「常用」
  await boards.assignRepo({ id: b, board: b1.id });
  // alpha 再聚合进「远程打字」：常用里必须原样保留（repos 固定，看板只是聚合视图）
  await boards.assignRepo({ id: a, board: b2.id });
  const d = await boards.listBoards();
  assert.deepEqual(d.boards.find((x) => x.id === b1.id).repos.map((r) => r.name), ['alpha', 'beta']);
  assert.deepEqual(d.boards.find((x) => x.id === b2.id).repos.map((r) => r.name), ['alpha']);
});

test('插位：同板重复 assign 按 before 调位次且不产生重复', async () => {
  const { a, b, c, ck } = await seed();
  const board = await boards.createBoard({ name: '板' });
  await boards.assignRepo({ id: a, board: board.id });
  await boards.assignRepo({ id: b, board: board.id });
  await boards.assignRepo({ id: c, board: board.id });
  // a 已在板内：插到 c 前面 → b, a, c，且不重复（before 按 **key** 定位）
  const r = await boards.assignRepo({ id: a, board: board.id, before: ck });
  assert.equal(r.added, false);
  const d = await boards.getBoard(board.id);
  assert.deepEqual(d.repos.map((x) => x.name), ['beta', 'alpha', 'gamma']);
});

test('移除：带 board 只摘那一板（其他板保留）；不带 board 从所有板摘出', async () => {
  const { a, b } = await seed();
  const b1 = await boards.createBoard({ name: '常用' });
  const b2 = await boards.createBoard({ name: '远程打字' });
  await boards.assignRepo({ id: a, board: b1.id });
  await boards.assignRepo({ id: a, board: b2.id });
  await boards.assignRepo({ id: b, board: b1.id });
  // 从「常用」移出：「远程打字」保留
  const r1 = await boards.assignRepo({ id: a, board: b1.id, remove: true });
  assert.equal(r1.removed, true);
  let d = await boards.listBoards();
  assert.deepEqual(d.boards.find((x) => x.id === b1.id).repos.map((r) => r.name), ['beta']);
  assert.deepEqual(d.boards.find((x) => x.id === b2.id).repos.map((r) => r.name), ['alpha']);
  // 不带 board：所有板摘出 → 回未分组
  const r2 = await boards.assignRepo({ id: a, remove: true });
  assert.equal(r2.count, 1);
  d = await boards.listBoards();
  assert.deepEqual(d.boards.find((x) => x.id === b2.id).repos, []);
  assert.ok(d.unassigned.some((r) => r.name === 'alpha'));
});

test('改删：重命名 / 改描述 / 删板释放成员（登记不动）', async () => {
  const { a } = await seed();
  const board = await boards.createBoard({ name: '旧名' });
  await boards.assignRepo({ id: a, board: board.id });
  await boards.updateBoard(board.id, { name: '新名' });
  // 领域描述已改为文档：updateBoard 不再收 desc
  await assert.rejects(() => boards.updateBoard(board.id, { desc: '新描述' }), /描述已改为文档/);
  assert.equal((await boards.getBoard(board.id)).name, '新名');
  // 同名校验
  await boards.createBoard({ name: '另一板' });
  await assert.rejects(() => boards.updateBoard(board.id, { name: '另一板' }), /同名/);
  const r = await boards.removeBoard(board.id);
  assert.equal(r.released, 1);
  const d = await boards.listBoards();
  assert.equal(d.boards.length, 1);
  // 旧板里的 alpha 回未分组，与从未入板的 beta/gamma 并列
  assert.deepEqual(d.unassigned.map((x) => x.name), ['alpha', 'beta', 'gamma']);
});

// #215：删组不能只把人挡在「先处理这些队列再删组」上——确认即连带删掉
// 「按该组上下文运行」的组队列与组任务，且只删这些（仓库队列不动）。
test('board.remove --force：组队列与组任务一起删，仓库队列不动', async () => {
  const { a, ak } = await seed();
  const board = await boards.createBoard({ name: '要删的组' });
  await boards.assignRepo({ id: a, board: board.id });
  const groupKey = board.key;
  const at = Date.now();
  let groupTopic = 0;
  let repoTopic = 0;
  repo.txw((conn) => {
    // 组队列（#197）：key = group:<组key>，repo_key / group_key 都指组自己
    conn.run(
      `INSERT INTO topics (key, repo_key, cwd, group_key, name, next_seq, ext, state, version,
                           deleted_at, created_at, updated_at)
       VALUES (:key, :g, '', :g, :name, 1, '{}', '', 0, NULL, :at, :at)`,
      { key: `group:${groupKey}`, g: groupKey, name: '要删的组', at }
    );
    groupTopic = Number(conn.get('SELECT id FROM topics WHERE key = :k', { k: `group:${groupKey}` }).id);
    // 仓库队列（组任务的落点：repo_topic_id 指它，group_topic_id 标归属组）
    conn.run(
      `INSERT INTO topics (key, repo_key, cwd, group_key, name, next_seq, ext, state, version,
                           deleted_at, created_at, updated_at)
       VALUES (:key, :r, :cwd, NULL, :cwd, 1, '{}', '', 0, NULL, :at, :at)`,
      { key: 'repo-queue-' + ak, r: ak, cwd: join(dir, 'alpha'), at }
    );
    repoTopic = Number(conn.get('SELECT id FROM topics WHERE key = :k', { k: 'repo-queue-' + ak }).id);
    conn.run(
      `INSERT INTO tasks (repo_topic_id, group_topic_id, seq, status, body, ext, feedback, from_src,
                          blocks_following, round, deleted_at, created_at, updated_at)
       VALUES (:t, :g, 1, 'pending', 'x', '{}', '', 'cli', 0, 1, NULL, :at, :at)`,
      { t: repoTopic, g: groupTopic, at }
    );
  });

  // 默认挡下：说人话 + 给出 force 出口
  await assert.rejects(() => boards.removeBoard(board.id), /队列/);
  // 计数进了列表投影（面板的确认框读它）
  const listed = (await boards.listBoards()).boards.find((b) => b.id === board.id);
  assert.equal(listed.queueCount, 1);
  assert.equal(listed.taskCount, 1);

  const r = await boards.removeBoard(board.id, { force: true });
  assert.equal(r.queues, 1, '回执：连带删了 1 条组队列');
  assert.equal(r.tasks, 1, '回执：连带删了 1 条组任务');
  const left = repo.txw((conn) => ({
    groupTopic: conn.get('SELECT count(*) AS c FROM topics WHERE id = :t', { t: groupTopic }).c,
    groupTasks: conn.get('SELECT count(*) AS c FROM tasks WHERE group_topic_id = :t', { t: groupTopic }).c,
    repoTopic: conn.get('SELECT count(*) AS c FROM topics WHERE id = :t', { t: repoTopic }).c,
  }));
  assert.deepEqual(left, { groupTopic: 0, groupTasks: 0, repoTopic: 1 }, '只删组队列与组任务，仓库队列保留');
});

test('删除仓库登记：看板（可能多个）里的引用同步摘除', async () => {
  const { a, b } = await seed();
  const board = await boards.createBoard({ name: '板' });
  await boards.assignRepo({ id: a, board: board.id });
  await boards.assignRepo({ id: b, board: board.id });
  await repos.removeRepo(a);
  const d = await boards.listBoards();
  assert.deepEqual(d.boards[0].repos.map((r) => r.name), ['beta']);
});

test('导入：按 key 匹配；同名板合并；本地未拥有的 key 保留占位', async () => {
  const { ak, bk } = await seed(); // alpha / beta（key = 仓库身份）
  const json = JSON.stringify({
    boards: [
      { name: '导入板', repos: [{ key: ak }, { key: 'github.com/nobody/nope' }] },
      { name: '导入板', repos: [{ key: bk }] }, // 同名 → 合并
    ],
  });
  const r = await boards.importBoards({ json });
  assert.equal(r.created, 1);
  assert.equal(r.merged, 1);
  // matched = 3：alpha + beta + 那条「本地未拥有」的占位 key
  // （完整复制导出方的组布局 —— 本地没有的也占位置，等 clone 补齐后转正）
  assert.equal(r.matched, 3);
  assert.equal(r.unmatched.length, 0);
  const d = await boards.listBoards();
  assert.equal(d.boards.length, 1);
  assert.deepEqual(d.boards[0].repos.map((x) => x.name), ['alpha', 'github.com/nobody/nope', 'beta']);
  // 占位成员：本地没有登记，present=false 标出来
  const ghost = d.boards[0].repos.find((x) => x.key === 'github.com/nobody/nope');
  assert.equal(ghost.present, false);
});

test('导入：坏 JSON / 空 boards 报入参错误', async () => {
  await assert.rejects(() => boards.importBoards({ json: '{oops' }), /解析失败/);
  await assert.rejects(() => boards.importBoards({ json: '{"boards":[]}' }), /boards/);
});

test('导出可回灌：导出 → 清空看板 → 导入还原成员', async () => {
  const { a, b, c } = await seed();
  const board = await boards.createBoard({ name: '回灌板', desc: 'round-trip' });
  await boards.assignRepo({ id: a, board: board.id });
  await boards.assignRepo({ id: b, board: board.id });
  const exported = await boards.exportBoards();
  await boards.removeBoard(board.id);
  assert.equal((await boards.listBoards()).unassigned.length, 3);
  const back = await boards.importBoards({ json: JSON.stringify(exported) });
  assert.equal(back.created, 1);
  assert.equal(back.matched, 2);
  const d = await boards.listBoards();
  assert.deepEqual(d.boards[0].repos.map((x) => x.name), ['alpha', 'beta']);
  assert.deepEqual(d.unassigned.map((x) => x.name), ['gamma']);
  assert.ok(c); // gamma 保持未分组
});

test('组内描述：挂在成员关系上，非成员报错，摘出成员时描述一起消失', async () => {
  const { a, b, ak } = await seed();
  const board = await boards.createBoard({ name: '常用' });
  const other = await boards.createBoard({ name: '远程打字' });
  await boards.assignRepo({ id: a, board: board.id });
  await boards.assignRepo({ id: a, board: other.id });

  // 写入：同一仓库在不同看板里的组内描述互不相干——各自一篇 group_repo ref 文档，
  // 绑定挂在 board.repoDocs[仓库 key] 上（v13 起不再有文本摘要字段）。
  const n1 = await boards.setBoardRepoNote({ id: a, board: board.id, note: '主力开发仓库' });
  const n2 = await boards.setBoardRepoNote({ id: a, board: other.id, note: '只是参考实现' });
  assert.notEqual(n1.refId, n2.refId, '不同看板各自一篇描述文档');
  let stored = await repos.loadStore();
  const docRefOf = (name) => stored.boards.find((x) => x.name === name).repoDocs[ak];
  assert.equal(docRefOf('常用').ref, n1.refId);
  assert.equal(docRefOf('远程打字').ref, n2.refId);
  assert.equal((await getDoc({ ref: 'ref:' + n1.refId })).body, '# 常用 · alpha\n\n主力开发仓库\n');
  assert.equal((await getDoc({ ref: 'ref:' + n2.refId })).body, '# 远程打字 · alpha\n\n只是参考实现\n');
  assert.equal((await boards.getBoard(board.id)).repos.find((r) => r.key === ak).noteDocId, 'ref:' + n1.refId);

  // 仓库支持按绝对路径定位（与 repo get 同款）；返回的是 key（仓库身份）
  const byPath = await boards.setBoardRepoNote({ id: join(dir, 'alpha'), board: board.id, note: '按路径写入' });
  assert.equal(byPath.key, ak);

  // 非成员显式报错（不静默挂到没人读的地方）
  await assert.rejects(
    () => boards.setBoardRepoNote({ id: b, board: board.id, note: 'x' }),
    /不在看板/
  );

  // 清除：note 留空 = 解绑文档（repoDocs[key] 删掉，投影的 noteDocId 也清空）
  await boards.setBoardRepoNote({ id: a, board: other.id, note: '' });
  stored = await repos.loadStore();
  assert.equal(stored.boards.find((x) => x.name === '远程打字').repoDocs?.[ak], undefined);
  assert.equal((await boards.getBoard(other.id)).repos.find((r) => r.key === ak).noteDocId, '');

  // 摘出成员：描述随成员关系一起从组里消失（组里不再有该成员，也就读不到它的描述）
  await boards.setBoardRepoNote({ id: a, board: board.id, note: '临时' });
  await boards.assignRepo({ id: a, board: board.id, remove: true });
  const d = await boards.listBoards();
  assert.ok(!d.boards.find((x) => x.name === '常用').repos.some((r) => r.name === 'alpha'));
  assert.ok(
    !(await boards.getBoard(board.id)).repos.some((r) => r.key === ak),
    '摘出成员后组内不再呈现该成员，描述也随之消失'
  );
});

test('导入导出：组内描述随绑定的 ref 文档往返', async () => {
  const { a, ak } = await seed();
  const board = await boards.createBoard({ name: '回灌板' });
  await boards.assignRepo({ id: a, board: board.id });
  const written = await boards.setBoardRepoNote({ id: a, board: board.id, note: '角色说明' });

  // 导出布局带 repoDocs 绑定（不再有文本摘要 repos[].note）；正文随 docsFiles 走
  const layout = await transfer.repoExport({ boardKeys: [board.key] });
  const bd = layout.boards.find((x) => x.name === '回灌板');
  assert.deepEqual(bd.repos, [{ key: ak }]);
  assert.deepEqual(bd.repoDocs, { [ak]: { ref: written.refId } });
  const noteBody = '# 回灌板 · alpha\n\n角色说明\n';
  const docsFiles = [{ refId: written.refId, data: Buffer.from(noteBody, 'utf8') }];
  assert.equal(await store.readOwnDoc(written.refId), noteBody, '导出方正文就是这篇 ref 文档');

  // 清空后用导出的布局回灌，组内描述绑定与正文一并还原
  await repos.mutateStore((s) => { s.repos = []; s.boards = []; });
  for (const f of await store.listOwnDocs()) await store.removeOwnDoc(f.id);
  const back = await transfer.repoImport({ json: JSON.stringify(layout), docsFiles, clone: 'none' });
  assert.ok(back.created.length >= 1);
  const stored = await repos.loadStore();
  assert.equal(stored.boards.find((x) => x.name === '回灌板').repoDocs[ak].ref, written.refId);
  assert.equal((await getDoc({ ref: 'ref:' + written.refId })).body, noteBody);
  const d = await boards.getBoard('回灌板');
  assert.equal(d.repos.find((r) => r.key === ak).noteDocId, 'ref:' + written.refId);
});

test('中心清单：listRepos 返回扁平列表（按名排序），每条带所属看板', async () => {
  const { a, b, c } = await seed(); // alpha / beta / gamma
  const b1 = await boards.createBoard({ name: '常用' });
  const b2 = await boards.createBoard({ name: '远程打字' });
  await boards.assignRepo({ id: a, board: b1.id });
  await boards.assignRepo({ id: b, board: b1.id });
  // alpha 再聚合进「远程打字」：一个仓库可以同时在多个看板里（**复制**不是移动）
  await boards.assignRepo({ id: a, board: b2.id });

  const list = await repos.listRepos();
  // 扁平：一份中心清单，按名字排序，每条只出现一次
  assert.deepEqual(list.map((r) => r.name), ['alpha', 'beta', 'gamma']);

  const alpha = list.find((r) => r.name === 'alpha');
  assert.deepEqual(alpha.boards.map((x) => x.name).sort(), ['常用', '远程打字'],
    '一个仓库可以同时属于多个看板（加入 = 复制一份归属）');

  const gamma = list.find((r) => r.name === 'gamma');
  assert.deepEqual(gamma.boards, [], '没归组也照样在中心清单里');
  assert.ok(gamma.path, '中心清单里每条都带路径');
  assert.ok(c, 'gamma 存在');
});

test('仓库上下文：按路径查到仓库与它所在的看板（本地任务的上下文来源）', async () => {
  const { a, b } = await seed();
  const board = await boards.createBoard({ name: '常用', desc: '常用参考' });
  await boards.assignRepo({ id: a, board: board.id });
  await boards.assignRepo({ id: b, board: board.id });

  const map = await repos.contextMap();
  const ctx = map.get(repos.normalizePathKey(join(dir, 'alpha')));
  assert.ok(ctx, '按路径能查到仓库');
  assert.equal(ctx.name, 'alpha');
  assert.equal(ctx.boards.length, 1);
  assert.equal(ctx.boards[0].name, '常用');

  // 直接按路径取（localtask 用的是这个入口）
  const one = await repos.contextForPath(join(dir, 'alpha'));
  assert.equal(one.name, 'alpha');
  assert.equal(one.boards[0].name, '常用');
  // 没登记过的目录 → null（不是报错）
  assert.equal(await repos.contextForPath(join(dir, 'never-registered')), null);
});

// ─── 占位成员（组里引用、本机未登记）────────────────────────────────────

test('占位成员带线索：导入的脚步能显示名字、知道该 clone 哪个地址', async () => {
  const board = await boards.createBoard({ name: 'nx' });
  await boards.assignRepo({ key: 'local/ghost', board: board.id });
  await boards.setMemberHint({
    board: board.name,
    key: 'local/ghost',
    name: 'ghost',
    remote: 'git@github.com:o/ghost.git',
  });
  const d = await boards.getBoard(board.name);
  const m = d.repos.find((x) => x.key === 'local/ghost');
  assert.equal(m.name, 'ghost', '有线索就显示名字，不是干瘪的 key');
  assert.equal(m.present, false);
  assert.equal(m.clonable, true, '有 remote 才算「克隆得回来」');
  assert.equal(m.remote, 'git@github.com:o/ghost.git');
});

test('重绑占位 → 本机 key：原位替换、组内描述跟着走、登记不动', async () => {
  const { a, ak } = await seed(); // 无 remote → key = local/alpha
  const board = await boards.createBoard({ name: 'nx' });
  await boards.assignRepo({ key: 'local/ghost', board: board.id });
  await boards.assignRepo({ key: 'local/other', board: board.id });
  const noted = await boards.setBoardRepoNote({ key: 'local/ghost', board: board.id, note: '导入方留下的位置描述' });
  await boards.setMemberHint({ board: board.id, key: 'local/ghost', name: 'ghost' });
  const before = (await repos.listRepos()).find((r) => r.id === a);

  const r = await boards.rekeyMember({ from: 'local/ghost', to: a, board: board.id });
  assert.equal(r.merged, false);
  assert.equal(r.movedDoc, true, '组内描述文档绑定跟着 key 搬走');

  const d = await boards.getBoard(board.id);
  assert.deepEqual(d.repos.map((m) => m.key), [before.key, 'local/other'], '原位替换，顺序不变');
  assert.equal(d.repos[0].name, 'alpha');
  // 描述不再是文本字段：repoDocs 的绑定从占位 key 搬到本机 key，正文不变
  assert.equal(d.repos[0].noteDocId, 'ref:' + noted.refId);
  const stored = (await repos.loadStore()).boards.find((x) => x.id === board.id);
  assert.equal(stored.repoDocs[ak].ref, noted.refId);
  assert.equal(stored.repoDocs['local/ghost'], undefined);
  assert.match((await getDoc({ ref: 'ref:' + noted.refId })).body, /导入方留下的位置描述/);

  const after = (await repos.listRepos()).find((x) => x.id === a);
  assert.equal(after.key, before.key, '登记（身份）不能被占位 key 改写');
});

test('重绑到已在组里的仓库：合并，占位被摘掉且不重复', async () => {
  const { a } = await seed();
  const board = await boards.createBoard({ name: 'nx' });
  await boards.assignRepo({ id: a, board: board.id });
  await boards.assignRepo({ key: 'local/ghost', board: board.id });

  const r = await boards.rekeyMember({ from: 'local/ghost', to: a, board: board.id });
  assert.equal(r.merged, true);
  const d = await boards.getBoard(board.id);
  assert.deepEqual(d.repos.map((m) => m.key), [r.to]);
});

test('重绑连带改绑定：linked 指向占位 key 的一起改指，绑定描述保留', async () => {
  const { a } = await seed();
  const board = await boards.createBoard({ name: 'nx' });
  await boards.assignRepo({ key: 'local/ghost', board: board.id });
  const ref = await repos.addRepo({
    path: join(dir, 'refx'),
    name: 'refx', key: 'local/refx',
    type: 'ref',
    linked: [{ kind: 'repo', id: 'local/ghost', note: '给 ghost 用' }],
  });

  const r = await boards.rekeyMember({ from: 'local/ghost', to: a, board: board.id });
  assert.equal(r.relinked, 1);
  const after = (await repos.listRepos()).find((x) => x.id === ref.id);
  assert.equal(after.linked[0].id, r.to, '只改成员不改绑定，ref check 会一直报死链');
  assert.equal(after.linked[0].note, '给 ghost 用');
});

test('清理占位连带摘死链：指向被清 key 的绑定一起消失', async () => {
  await seed();
  const board = await boards.createBoard({ name: 'nx' });
  await boards.assignRepo({ key: 'local/ghost', board: board.id });
  const ref = await repos.addRepo({
    path: join(dir, 'refy'),
    name: 'refy', key: 'local/refy',
    type: 'ref',
    linked: [{ kind: 'repo', id: 'local/ghost' }],
  });

  await boards.prunePlaceholders({ board: board.id, apply: true });
  const after = (await repos.listRepos()).find((x) => x.id === ref.id);
  assert.deepEqual(after.linked, []);
});

test('清理占位：无远程的可预览可落盘，有远程的要 --all 才清', async () => {
  const { a } = await seed();
  const board = await boards.createBoard({ name: 'nx' });
  await boards.assignRepo({ id: a, board: board.id });
  await boards.assignRepo({ key: 'local/ghost', board: board.id });
  await boards.assignRepo({ key: 'github.com/o/remote', board: board.id });
  await boards.setMemberHint({
    board: board.id,
    key: 'github.com/o/remote',
    name: 'remote',
    remote: 'git@github.com:o/remote.git',
  });

  const dry = await boards.prunePlaceholders({ board: board.id });
  assert.equal(dry.total, 1, '带 remote 的占位默认留着（clone 得回来）');
  assert.equal(dry.items[0].key, 'local/ghost');

  const all = await boards.prunePlaceholders({ board: board.id, all: true, apply: true });
  assert.equal(all.total, 2);
  const d = await boards.getBoard(board.id);
  assert.equal(d.repos.length, 1, '清理后只剩真实成员');
  assert.equal(d.repos[0].key, (await repos.listRepos()).find((r) => r.id === a).key);
});
