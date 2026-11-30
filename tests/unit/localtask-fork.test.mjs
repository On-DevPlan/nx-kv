// **就地重开 + history 链**（任务 #74）：
//
//   pending → consumed（已领取）→（完成）→ 就地回 pending（history 留档）
//
// 不再新建 md / 归档取代（#59 旧口径仅保留对已 archived 行的拒绝）。
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb } from '../../src/core/db/index.js';  // T05：库化后测试清理要先关连接（Windows rmSync 否则 EBUSY）

let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'nx-kv-fork-'));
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

async function seed(cwd) {
  const localtask = await import('../../src/modules/localtask/service.js');
  const { waitForTask } = await import('../../src/modules/claim/wait.js');
  mkdirSync(cwd, { recursive: true });
  await localtask.addTask({ text: '改登录页', cwd });
  const first = await waitForTask({ cwd, summary: '开干', timeoutSec: 1, open: false });
  assert.equal(first.status, 'ok');
  const done = await localtask.completeTask({ cwd, id: first.task.id, summary: '第一轮完成' });
  assert.equal(done.status, 'ok');
  return { localtask, first, done };
}

test('重开派生新任务：新编号接着做，父保持 done，task_links 连接', async () => {
  const cwd = join(dir, 'p1');
  const { localtask, first, done } = await seed(cwd);

  const re = await localtask.reopenTask({ cwd, id: first.task.id, text: '# 第二轮\n\n加暗色模式' });
  assert.equal(re.status, 'ok');
  assert.notEqual(re.id, first.task.id, '派生 = 新编号（每轮一个号）');
  assert.equal(re.forked, false);
  assert.equal(re.task.status, 'pending', '新任务立即可领');
  // 父任务定格：done 保持 done（上一轮交付事实不消失）
  const parent = await localtask.getTask({ cwd, id: first.task.id });
  assert.equal(parent.status, 'done', '父 done 保持不变');
  assert.equal(parent.completedAt, done.task.completedAt, '父交付时刻原样');
  assert.match(parent.text, /改登录页/, '父保留原正文（链可视化看每一轮的完整正文）');

  assert.match(re.task.text, /暗色模式/, '新任务带显式 text（面板拼好整篇回写的口径不变）');
  assert.equal(re.task.reopenCount, 1, 'round = 父.round + 1（视图 reopenCount = round-1）');
  assert.equal(re.parentId, first.task.id);

  // 谱系：task_lineage(child=新, parent=旧)。v24 起宿主只记结构，不再有 type。
  const { lineage: lineageRepo } = await import('../../src/modules/localtask/infra/repo/index.js');
  const topicId = localtask.repo.topics.getTopic(localtask.normalizeCwd(cwd).key).id;
  const parentRow = localtask.repo.tasks.getTaskRow(topicId, first.task.id);
  assert.equal(lineageRepo.hasParent(parentRow.row.id), false, '父没有来源');
  const kids = lineageRepo.childrenOf(parentRow.row.id);
  assert.equal(kids.length, 1, '父派生了一条');
  assert.equal(kids[0].seq, re.id, '子任务 = 新派生的那条');
  // 树查询：一次递归拿祖先 + 后代
  const tree = lineageRepo.treeOf(parentRow.row.id);
  assert.equal(tree.ancestors.length, 0, '父是根');
  assert.equal(tree.descendants.length, 1);
});

test('cancelled 不能重开；done 可多次重开成链 R1→R2→R3', async () => {
  const cwd = join(dir, 'p2');
  const { localtask, first } = await seed(cwd);
  const re1 = await localtask.reopenTask({ cwd, id: first.task.id, text: '# 第二轮' });
  assert.notEqual(re1.id, first.task.id, '派生新编号');
  const re2 = await localtask.reopenTask({ cwd, id: re1.id, text: '# 第三轮' });
  assert.notEqual(re2.id, re1.id, 'R2 再派生 R3');
  assert.equal(re2.task.reopenCount, 2, 'round 每轮 +1');

  // 链上三点：R1(done) → R2(cancelled？否——R2 被 R3 取代) …
  // 状态口径：done 父保持；claimed/pending 父 → cancelled + superseded
  const r1 = await localtask.getTask({ cwd, id: first.task.id });
  const r2 = await localtask.getTask({ cwd, id: re1.id });
  const r3 = await localtask.getTask({ cwd, id: re2.id });
  assert.equal(r1.status, 'done', 'R1 是 done 父 → 保持');
  assert.equal(r2.status, 'cancelled', 'R2 被 R3 取代 → cancelled');
  assert.equal(r3.status, 'pending', 'R3 是当前尖 → pending');

  // cancelled 行不能再重开（防止死记录复活）
  const cwd2 = join(dir, 'p2b');
  const seed2 = await seed(cwd2);
  const rr = await localtask.reopenTask({ cwd: cwd2, id: seed2.first.task.id, text: '# 先取消' });
  // 用 tombstone 语义函数定格（status 已从 updateTask 通用 patch 移出——
  // 测试不能再借通用口子直写状态，否则守卫护栏测的是假前提）
  const tid2 = localtask.repo.topics.getTopic(localtask.normalizeCwd(cwd2).key).id;
  localtask.repo.tasks.tombstoneAsCancelled(tid2, rr.id);
  await assert.rejects(
    () => localtask.reopenTask({ cwd: cwd2, id: rr.id, text: '# 不行' }),
    /已取消/,
  );
});

test('终态（done / cancelled）的上游不再挡住后来者', async () => {
  const { findFirstReadyPending } = await import('../../src/core/workflow/readiness.js');
  const cancelled = { id: 1, status: 'cancelled', completedAt: '', deletedAt: '', blockBy: [] };
  const follower = { id: 2, status: 'pending', deletedAt: '', blockBy: [1] };
  assert.equal(Number(findFirstReadyPending([cancelled, follower]).id), 2, '已取消的上游不再挡人');

  // done 同样不挡（终态 = 已了结）
  const done = { id: 1, status: 'done', completedAt: '2026-11-01 10:00:00', deletedAt: '', blockBy: [] };
  assert.equal(Number(findFirstReadyPending([done, follower]).id), 2, '已交付的上游不再挡人');

  // claimed（在干、没交付）**要**挡：闸门/依赖仍然有效
  const claimed = { id: 1, status: 'claimed', completedAt: '', deletedAt: '', blockBy: [] };
  assert.equal(findFirstReadyPending([claimed, follower]), null, '已领取未交付的上游继续挡人');
});

test('面板分桶：done / cancelled 各占一桶，都不算进行中', async () => {
  const { splitQueueTasks, sortTasksForDisplay } = await import(
    '../../src/web/frontend/modules/board/board-view.js'
  );
  const tasks = [
    { id: 1, status: 'pending' },
    { id: 2, status: 'claimed' },
    { id: 3, status: 'done' },
    { id: 4, status: 'cancelled' },
  ];
  const split = splitQueueTasks(tasks);
  assert.deepEqual(split.pending.map((t) => t.id), [1], '终态不在待领取里');
  assert.deepEqual(split.claimed.map((t) => t.id), [2], '已领取（在干）单列');
  assert.deepEqual(split.done.map((t) => t.id), [3], '已交付单列');
  assert.deepEqual(split.cancelled.map((t) => t.id), [4], '已取消单列');
  assert.deepEqual(sortTasksForDisplay(tasks).map((t) => t.id), [1, 2, 3, 4]);
});

test('就地重开保留时间目标声明（再次领取重新计时）', async () => {
  const localtask = await import('../../src/modules/localtask/service.js');
  const cwd = join(dir, 'p4');
  mkdirSync(cwd, { recursive: true });
  const added = await localtask.addTask({ text: '带时限的活', cwd, timegoal: { duration: '2h' } });
  assert.equal(added.task.timegoal.duration, '2h');

  const re = await localtask.reopenTask({ cwd, id: added.task.id, text: '# 第二轮' });
  assert.notEqual(re.id, added.task.id, '派生新编号');
  assert.equal(re.task.timegoal.duration, '2h', '时间目标声明跟着活走');
});

test('comment kind 也派生新任务（type=comment），反馈段跟正文走', async () => {
  const localtask = await import('../../src/modules/localtask/service.js');
  const cwd = join(dir, 'p5');
  mkdirSync(cwd, { recursive: true });
  const added = await localtask.addTask({ text: '# 原文\n\n做某事', cwd });
  const re = await localtask.reopenTask({
    cwd,
    id: added.task.id,
    kind: 'comment',
    feedback: '这里不对',
  });
  assert.equal(re.status, 'ok');
  assert.notEqual(re.id, added.task.id, 'comment 也派生新编号');
  assert.equal(re.kind, 'comment');
  assert.match(re.task.text, /这里不对/, '反馈段跟正文走');

  // 谱系上只记结构（v24 起宿主不存派生类型）
  const { lineage: lineageRepo } = await import('../../src/modules/localtask/infra/repo/index.js');
  const topicId = localtask.repo.topics.getTopic(localtask.normalizeCwd(cwd).key).id;
  const parentRow = localtask.repo.tasks.getTaskRow(topicId, added.task.id);
  const kids = lineageRepo.childrenOf(parentRow.row.id);
  assert.equal(kids.length, 1);
});

test('搬队列：不写派生边（否则冒充反馈 / 虚增轮次），搬迁由 ext_move_from 双向承载', async () => {
  const localtask = await import('../../src/modules/localtask/service.js');
  const { waitForTask } = await import('../../src/modules/claim/wait.js');
  const cwdA = join(dir, 'mv-a');
  const cwdB = join(dir, 'mv-b');
  mkdirSync(cwdA, { recursive: true });
  mkdirSync(cwdB, { recursive: true });
  await localtask.addTask({ text: 'R1', cwd: cwdA });
  const r1 = await waitForTask({ cwd: cwdA, summary: 's', timeoutSec: 1, open: false });
  await localtask.completeTask({ cwd: cwdA, id: r1.task.id, summary: 'R1 完成' });
  const r2 = await localtask.reopenTask({ cwd: cwdA, id: r1.task.id, text: 'R2' });

  // R2 搬到 B 队列
  const upd = await localtask.updateTask({ cwd: cwdA, id: r2.id, moveTo: { cwd: cwdB } });
  assert.equal(upd.moved, true);

  const { db: dbFn } = await import('../../src/modules/localtask/infra/repo/index.js');
  const aid = localtask.repo.topics.ensureTopic(localtask.normalizeCwd(cwdA).key, { cwd: cwdA }).id;
  const bid = localtask.repo.topics.ensureTopic(localtask.normalizeCwd(cwdB).key, { cwd: cwdB }).id;

  // ① 搬迁不新增「派生」：谱系行数不变，只是跟着任务换了持有者（v24 起会搬）。
  const lineageInB = dbFn().all(
    `SELECT l.child_id AS child FROM task_lineage l JOIN tasks t ON t.id = l.child_id
      WHERE t.repo_topic_id = :bid`,
    { bid },
  );
  assert.equal(lineageInB.length, 1, '搬到 B 的 R2 带着自己的来源行');

  // ② 搬迁事实走任务行的 ext_move_from（双向可反查）
  const newRow = localtask.repo.tasks.getTaskRow(bid, upd.task.id);
  assert.equal(newRow.task.moveFrom?.key, localtask.normalizeCwd(cwdA).key, '新任务记住从哪来');
  assert.equal(newRow.task.moveFrom?.seq, r2.id, '新任务记住旧 seq');

  const oldRow = localtask.repo.tasks.getTaskRow(aid, r2.id);
  assert.equal(oldRow.task.moveFrom?.key, localtask.normalizeCwd(cwdB).key, '旧任务记住去哪了');
  assert.equal(oldRow.task.moveFrom?.seq, upd.task.id, '旧任务记住新 seq');

  // ③ 原来的谱系（R1→R2）没被丢掉，而是改指搬迁后的新行
  const r1RowId = localtask.repo.tasks.getTaskRow(aid, r1.task.id).row.id;
  const movedEdge = dbFn().get(
    'SELECT child_id AS child, parent_id AS parent FROM task_lineage WHERE parent_id = :p',
    { p: r1RowId },
  );
  assert.ok(movedEdge, 'R1 仍有一条子行');
  assert.equal(movedEdge.child, newRow.row.id, '子行改指搬迁后的新任务');
  assert.equal(movedEdge.parent, r1RowId, '父仍是 R1');

  // ④ v24 修复点：搬迁不再断链。被搬的任务仍能追溯到 R1，而不是变成根。
  //    （旧行为是「新身份 + 祖先为空」，只能靠 ext_move_from 反查。）
  const chain = await localtask.taskChain({ cwd: cwdB, id: upd.task.id });
  assert.equal(chain.ancestors.length, 1, '搬队列后仍能追溯来源');
  assert.equal(chain.ancestors[0].id, r1.task.id);
});

test('搬队列：源 order 摘除、目标 order 追加', async () => {
  const localtask = await import('../../src/modules/localtask/service.js');
  const cwdA = join(dir, 'mv-ord-a');
  const cwdB = join(dir, 'mv-ord-b');
  mkdirSync(cwdA, { recursive: true });
  mkdirSync(cwdB, { recursive: true });
  await localtask.addTask({ text: 'A1', cwd: cwdA });
  await localtask.addTask({ text: 'A2', cwd: cwdA });
  const moved = await localtask.updateTask({ cwd: cwdA, id: 1, moveTo: { cwd: cwdB } });
  assert.equal(moved.task.id, 1, '无冲突 → 保持同号（全局 id 不变）');

  const a = localtask.repo.topics.getTopic(localtask.normalizeCwd(cwdA).key);
  const b = localtask.repo.topics.getTopic(localtask.normalizeCwd(cwdB).key);
  assert.ok(!a.ext.ext_task_order?.includes(1), '源 order 摘除');
  assert.ok(b.ext.ext_task_order?.includes(1), '目标 order 追加');
  assert.equal(b.ext.ext_task_order.at(-1), 1, '追加到尾');
});

test('搬队列：目标队列同号冲突 → 重编号，旧号在返回值', async () => {
  const localtask = await import('../../src/modules/localtask/service.js');
  const cwdA = join(dir, 'mv-clash-a');
  const cwdB = join(dir, 'mv-clash-b');
  mkdirSync(cwdA, { recursive: true });
  mkdirSync(cwdB, { recursive: true });
  await localtask.addTask({ text: 'A 的', cwd: cwdA });
  await localtask.addTask({ text: 'B 占位', cwd: cwdB });
  const upd = await localtask.updateTask({ cwd: cwdA, id: 1, moveTo: { cwd: cwdB } });
  assert.equal(upd.moved, true);
  assert.notEqual(upd.task.id, 1, '同号 → 重编号');
  assert.equal(upd.movedFrom.id, 1, '旧号在返回值');
});

test('搬队列后闸门位置按目标队列 order 判定', async () => {
  const localtask = await import('../../src/modules/localtask/service.js');
  const { isReadyToClaim } = await import('../../src/core/workflow/readiness.js');
  const cwdA = join(dir, 'mv-gate-a');
  const cwdB = join(dir, 'mv-gate-b');
  mkdirSync(cwdA, { recursive: true });
  mkdirSync(cwdB, { recursive: true });
  await localtask.addTask({ text: '闸门', cwd: cwdB, blocksFollowing: true });
  const gate = await localtask.getTask({ cwd: cwdB, id: 1 });
  assert.equal(gate.blocksFollowing, true, '闸门就位');
  await localtask.addTask({ text: '后续', cwd: cwdB });
  await localtask.addTask({ text: '要搬的', cwd: cwdA });
  // 搬到 B 队列：闸门后面
  const moved = await localtask.updateTask({ cwd: cwdA, id: 1, moveTo: { cwd: cwdB } });
  assert.equal(moved.moved, true);
  // 闸门在 B 队列 order 里排在搬入任务前面 → 搬入任务被挡
  const rows = localtask.repo.topics.getTopic(localtask.normalizeCwd(cwdB).key).tasks.filter((x) => !x.deletedAt);
  const movedRow = rows.find((x) => x.id === moved.task.id);
  assert.equal(isReadyToClaim(movedRow, rows), false, '闸门挡住搬入任务');
});
