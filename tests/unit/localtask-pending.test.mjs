// localtask.pending：跨主题的「待领取」查询（一条 SQL join 任务与主题）。
//
// 钉住四件事：① 有 pending 时每行带主题 / cwd / 编号 / 标题 / 轮次 / ready / 创建时间；
// ② 没有 pending 时是空清单且 total=0；③ 软删除的任务不算；④ 没有 cwd 的主题
// （全局共享池）不丢，global=true。
// 另钉 ready 与 localtask tasks 同口径：闸门 / 依赖挡住的那条 ready=false。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'nx-kv-pending-'));
process.env.NX_KV_HOME = join(dir, 'home');
process.env.NX_KV_DB = join(dir, 'nxkv.db');
process.env.NX_KV_LOCALTASK_STORE = join(dir, 'localtasks.json');
process.env.NX_KV_REPOS_STORE = join(dir, 'repos.json');
process.env.NX_KV_DOCS_DIR = join(dir, 'docs');
process.env.NX_KV_WORKFLOW_STORE = join(dir, 'workflows');

const svc = await import('../../src/modules/localtask/service.js');
const { closeDb } = await import('../../src/core/db/index.js');

const projA = join(dir, 'proj-a');
const projB = join(dir, 'proj-b');
mkdirSync(projA, { recursive: true });
mkdirSync(projB, { recursive: true });

after(() => {
  try { closeDb(); } catch { /* 已关 */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* 忽略 */ }
});

test('有 pending：每个主题一行，含主题名 / key / cwd / 编号 / 标题 / 轮次 / ready / 创建时间', async () => {
  await svc.addTask({ cwd: projA, text: '# 甲任务\n\n正文' });
  const b = await svc.addTask({ cwd: projB, text: '# 乙任务\n\n正文' });
  const out = svc.listPendingTasks();

  assert.equal(out.total, 2);
  assert.equal(out.tasks.length, 2);
  // 主题之间按主题名稳定排序：proj-a < proj-b
  assert.deepEqual(out.tasks.map((t) => t.topic), ['proj-a', 'proj-b']);
  assert.deepEqual(out.tasks.map((t) => t.id), [1, 1]);
  const rowB = out.tasks[1];
  assert.equal(rowB.title, '乙任务');
  assert.equal(rowB.topicKey, svc.normalizeCwd(projB).key);
  assert.equal(rowB.cwd, svc.normalizeCwd(projB).cwd);
  assert.equal(rowB.global, false);
  assert.equal(rowB.round, 1);
  assert.equal(rowB.ready, true);
  assert.ok(rowB.createdAt, '创建时间在');
  // 本地时区戳：#298 发现 addTask 曾用 UTC 戳——新任务在 UTC+8 看来老了 8 小时，
  // 按任务时间排 topic 时永远排不到最上面。
  const createdMs = new Date(String(rowB.createdAt).replace(' ', 'T')).getTime();
  assert.ok(Math.abs(Date.now() - createdMs) < 60_000, 'createdAt 应为当前本地时间（非 UTC 戳）');
  assert.ok(rowB.rowId > 0, '全局行主键在');
  assert.equal(b.task.id, 1);
});

test('无 pending：空清单，total=0', async () => {
  svc.resetLocaltaskStore();
  await svc.addTask({ cwd: projA, text: '# 已做完\n\n正文' });
  const id = (await svc.getTopicView(svc.normalizeCwd(projA).key)).tasks[0].id;
  await svc.claimFirstPending(svc.normalizeCwd(projA).key, '领走');
  await svc.completeTask({ cwd: projA, id, summary: '做完了' });

  const out = svc.listPendingTasks();
  assert.equal(out.total, 0);
  assert.deepEqual(out.tasks, []);
});

test('软删除的任务不算', async () => {
  svc.resetLocaltaskStore();
  const a = await svc.addTask({ cwd: projA, text: '# 活的\n\n正文' });
  const b = await svc.addTask({ cwd: projA, text: '# 删掉的\n\n正文' });
  await svc.removeTask({ cwd: projA, id: b.task.id });

  const out = svc.listPendingTasks();
  assert.equal(out.total, 1);
  assert.deepEqual(out.tasks.map((t) => t.id), [a.task.id]);
  assert.equal(out.tasks[0].title, '活的');
});

test('全局共享池（主题没有 cwd）不丢：global=true', async () => {
  svc.resetLocaltaskStore();
  const key = svc.normalizeCwd(projA).key;
  svc.repo.topics.ensureTopic(key, { cwd: '', name: '共享池' });
  const inserted = svc.repo.tasks.insertTask(svc.repo.topics.getTopicRow(key).id, {
    text: '# 池里的活\n\n正文',
  });

  const out = svc.listPendingTasks();
  assert.equal(out.total, 1);
  assert.equal(out.tasks[0].topic, '共享池');
  assert.equal(out.tasks[0].cwd, '');
  assert.equal(out.tasks[0].global, true);
  assert.equal(out.tasks[0].id, inserted.id);
});

test('ready 与 localtask tasks 同口径：闸门 / 依赖未满足的那条 ready=false', async () => {
  svc.resetLocaltaskStore();
  const gate = await svc.addTask({ cwd: projA, text: '# 闸门\n\n正文', blocksFollowing: true });
  const after1 = await svc.addTask({ cwd: projA, text: '# 闸门后一\n\n正文' });
  const after2 = await svc.addTask({ cwd: projA, text: '# 闸门后二\n\n正文' });
  const byId = new Map(svc.listPendingTasks().tasks.map((t) => [t.id, t]));

  assert.equal(byId.get(gate.task.id).ready, true, '闸门自身可领（它挡后面，不挡自己）');
  assert.equal(byId.get(after1.task.id).ready, false, '闸门后面的被挡');
  assert.equal(byId.get(after2.task.id).ready, false);

  // 与 localtask tasks 逐条对照 —— 同一个判定函数，结论必须相同
  const view = await svc.getTopicView(svc.normalizeCwd(projA).key);
  for (const t of view.tasks.filter((x) => x.status === 'pending')) {
    assert.equal(byId.get(t.id).ready, t.ready, `#${t.id} 的 ready 与 tasks 不一致`);
  }
});

test('--cwd 只看一个主题，--limit 只取前 N 条（total 仍是全量）', async () => {
  svc.resetLocaltaskStore();
  await svc.addTask({ cwd: projA, text: '# A1\n\n正文' });
  await svc.addTask({ cwd: projB, text: '# B1\n\n正文' });
  await svc.addTask({ cwd: projB, text: '# B2\n\n正文' });

  const onlyB = svc.listPendingTasks({ cwd: projB });
  assert.deepEqual(onlyB.tasks.map((t) => t.title), ['B1', 'B2']);
  assert.equal(onlyB.total, 2);

  const limited = svc.listPendingTasks({ limit: 2 });
  assert.equal(limited.total, 3);
  assert.equal(limited.tasks.length, 2);
});

test('正在跑的任务单独一段：claimed 段带领取时间与领取方，pending 段不含它', async () => {
  svc.resetLocaltaskStore();
  await svc.addTask({ cwd: projA, text: '# 领走的\n\n正文' });
  await svc.addTask({ cwd: projA, text: '# 还在排的\n\n正文' });
  await svc.claimFirstPending(svc.normalizeCwd(projA).key, '领走', {
    key: svc.normalizeCwd(projA).key,
    name: 'proj-a',
  });

  const out = svc.listPendingTasks();
  assert.equal(out.total, 1, 'pending 只剩一条');
  assert.deepEqual(out.tasks.map((t) => t.title), ['还在排的']);
  assert.equal(out.claimedTotal, 1);
  assert.equal(out.claimed.length, 1);
  const c = out.claimed[0];
  assert.equal(c.title, '领走的');
  assert.equal(c.topic, 'proj-a');
  assert.equal(c.topicKey, svc.normalizeCwd(projA).key);
  assert.equal(c.cwd, svc.normalizeCwd(projA).cwd);
  assert.equal(c.global, false);
  assert.ok(c.claimedAt, '领取时间在');
  assert.ok(c.claimedByName, '领取方在');
});

test('claimed 段按领取时间倒序，并受 --cwd 过滤', async () => {
  svc.resetLocaltaskStore();
  await svc.addTask({ cwd: projA, text: '# A1\n\n正文' });
  await svc.addTask({ cwd: projB, text: '# B1\n\n正文' });
  svc.claimFirstPending(svc.normalizeCwd(projA).key, '');
  svc.claimFirstPending(svc.normalizeCwd(projB).key, '');

  const all = svc.listPendingTasks();
  assert.equal(all.claimedTotal, 2);

  const onlyB = svc.listPendingTasks({ cwd: projB });
  assert.equal(onlyB.claimedTotal, 1);
  assert.equal(onlyB.claimed[0].title, 'B1');
  assert.equal(onlyB.tasks.length, 0, 'B 的活已被领走，pending 为空');
});

test('没有 pending 但有正在跑的任务：仍返回 claimed 段（不早退成空）', async () => {
  svc.resetLocaltaskStore();
  await svc.addTask({ cwd: projA, text: '# 唯一一条\n\n正文' });
  svc.claimFirstPending(svc.normalizeCwd(projA).key, '');

  const out = svc.listPendingTasks();
  assert.equal(out.total, 0);
  assert.deepEqual(out.tasks, []);
  assert.equal(out.claimedTotal, 1);
  assert.equal(out.claimed[0].title, '唯一一条');
});

test('软删的正在跑任务不算（与 pending 同一套排除口径）', async () => {
  svc.resetLocaltaskStore();
  const a = await svc.addTask({ cwd: projA, text: '# 删掉的\n\n正文' });
  svc.claimFirstPending(svc.normalizeCwd(projA).key, '');
  await svc.removeTask({ cwd: projA, id: a.task.id });

  const out = svc.listPendingTasks();
  assert.equal(out.claimedTotal, 0);
  assert.deepEqual(out.claimed, []);
});
