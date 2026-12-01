// 搬队列的边类型与派生判据（v23）。
//
// 锁四件事（正是「reopen 冒充搬队列」造成的三个矛盾）：
//   ① 搬队列写的是 `type='move'`，不再污染 `reopen`；
//   ② 旧任务的 childRoundCount **不变 0**（换队列不是「又做了一轮」）；
//   ③ 旧任务的 supersededBy 为空（它没有被取代，只是搬走了）；
//   ④ 新旧任务的 round **相同**（同一轮换了队列）。
// 对照组：真正的反馈仍然写 `reopen`，childRoundCount=1、supersededBy 非空、round +1。
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const sb = mkdtempSync(join(tmpdir(), 'nx-kv-move-link-'));
process.env.NX_KV_REPOS_STORE = join(sb, 'repos.json');
process.env.NX_KV_LOCALTASK_STORE = join(sb, 'localtasks.json');
process.env.NX_KV_DOCS_DIR = join(sb, 'docs');
process.env.NX_KV_WORKFLOW_STORE = join(sb, 'workflows');

const repos = await import('../../src/modules/repos/service.js');
const boards = await import('../../src/modules/repos/boards.js');
const svc = await import('../../src/modules/localtask/service.js');
const mod = (await import('../../src/modules/localtask/index.js')).default;
const updateAction = mod.actions.find((a) => a.id === 'localtask.update');
const reopenAction = mod.actions.find((a) => a.id === 'localtask.reopen');
const { submitTask } = await import('../../src/modules/localtask/lifecycle/add.js');
const { db } = await import('../../src/modules/localtask/infra/repo/open.js');

process.on('exit', () => {
  try {
    rmSync(sb, { recursive: true, force: true });
  } catch {
    /* 清理失败不影响结果 */
  }
});

const dirA = join(sb, 'proj-a');
const dirB = join(sb, 'proj-b');
mkdirSync(dirA, { recursive: true });
mkdirSync(dirB, { recursive: true });
const repoA = await repos.addRepo({ path: dirA, name: 'proj-a', desc: 'A', remote: 'https://github.com/me/a' });
const repoB = await repos.addRepo({ path: dirB, name: 'proj-b', desc: 'B', remote: 'https://github.com/me/b' });
const board = await boards.createBoard({ name: '搬队列测试组', desc: '' });
await boards.assignRepo({ key: repoA.key, board: board.id });
await boards.assignRepo({ key: repoB.key, board: board.id });

/** 读某条任务（按队列内 seq）在 task_links 里的入边类型。 */
function inboundLinkTypes(key, seq) {
  const topic = db().get('SELECT id FROM topics WHERE key = :k', { k: key });
  if (!topic) return [];
  const row = db().get('SELECT id FROM tasks WHERE repo_topic_id = :t AND seq = :s', { t: topic.id, s: seq });
  if (!row) return [];
  return db()
    .all('SELECT type FROM task_links WHERE dst_id = :id', { id: row.id })
    .map((x) => String(x.type));
}

test('搬队列写 move 边：不计轮次、不取代旧任务、round 不变', async () => {
  const r = await submitTask({ text: '# A 任务\n正文', board: board.id, project: repoA.key });
  const oldId = r.task.id;

  const upd = await updateAction.run({ id: oldId, cwd: dirA, project: repoB.key });
  assert.equal(upd.moved, true, '归属变了必须搬家');

  const aKey = svc.normalizeCwd(dirA).key;
  assert.deepEqual(inboundLinkTypes(aKey, oldId), ['move'], '搬队列的边类型必须是 move');

  const oldTask = await svc.getTask({ cwd: dirA, id: oldId });
  assert.equal(oldTask.childRoundCount, 0, '换队列不是「又做了一轮」——不能计入 childRoundCount');
  assert.equal(oldTask.supersededBy, null, '搬队列没有取代旧任务（它只是换了队列）');
  assert.equal(oldTask.childCount, 1, '但确实派生了一条（面板据此收起旧任务的入口）');

  const newTask = await svc.getTask({ cwd: dirB, id: upd.task.id });
  assert.equal(newTask.round, oldTask.round, '同一轮换了队列，round 不变');
});

test('对照：反馈写 reopen 边，计一轮、取代旧任务、round +1', async () => {
  const r = await submitTask({ text: '# 另一条\n正文', board: board.id, project: repoA.key });
  const oldId = r.task.id;
  const aKey = svc.normalizeCwd(dirA).key;

  const re = await reopenAction.run({ id: oldId, cwd: dirA, feedback: '这里不对', kind: 'reopen' });
  assert.equal(re.kind, 'reopen');

  assert.deepEqual(inboundLinkTypes(aKey, oldId), ['reopen'], '反馈的边类型仍是 reopen');

  const oldTask = await svc.getTask({ cwd: dirA, id: oldId });
  assert.equal(oldTask.childRoundCount, 1, '反馈派生的是下一轮');
  assert.ok(oldTask.supersededBy != null, '旧任务被取代，supersededBy 指向新任务');
  assert.equal(re.task.round, Number(oldTask.round) + 1, '新一轮 round +1');
});

test('评论仍是 reopen 编外的旁支：type=comment、不计轮次', async () => {
  const r = await submitTask({ text: '# 评论对象\n正文', board: board.id, project: repoA.key });
  const oldId = r.task.id;
  const aKey = svc.normalizeCwd(dirA).key;

  await reopenAction.run({ id: oldId, cwd: dirA, feedback: '一处批注', kind: 'comment', quote: '正文' });

  assert.deepEqual(inboundLinkTypes(aKey, oldId), ['comment']);
  const oldTask = await svc.getTask({ cwd: dirA, id: oldId });
  assert.equal(oldTask.childRoundCount, 0, '评论是旁支，旧任务照旧是链尖');
  assert.equal(oldTask.status !== 'cancelled', true, '评论不取消父任务');
});
