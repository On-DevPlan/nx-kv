// 搬队列 = **原地换归属**（v28 定案）。
//
// task_links 的语义是谱系——只记「一件活儿派生出另一件活儿」。搬队列不满足：
// 搬完还是那件活儿、同一轮、同一份正文，它是属性变更不是关系。所以：
//   ① 整行换 (repo_topic_id, seq)，**rowid 不变**——子记录与谱系边自动跟行走；
//   ② 不写任何 task_links 边；
//   ③ 旧 seq 在源队列退役（不产生 tombstone 行）；
//   ④ ext_move_from 记来源审计。
// 对照组：真正的反馈仍然写 `feedback` 边（计一轮、取代旧任务、round +1）。
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const sb = mkdtempSync(join(tmpdir(), 'nx-kv-relocate-'));
process.env.NX_KV_REPOS_STORE = join(sb, 'repos.json');
process.env.NX_KV_LOCALTASK_STORE = join(sb, 'localtasks.json');
process.env.NX_KV_DOCS_DIR = join(sb, 'docs');
process.env.NX_KV_WORKFLOW_STORE = join(sb, 'workflows');

const repos = await import('../../src/modules/repos/service.js');
const boards = await import('../../src/modules/repos/boards.js');
const svc = await import('../../src/modules/localtask/service.js');
const mod = (await import('../../src/modules/localtask/index.js')).default;
const updateAction = mod.actions.find((a) => a.id === 'localtask.update');
const feedbackAction = mod.actions.find((a) => a.id === 'localtask.feedback');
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

test('搬队列原地换归属：rowid 不变、不写边、旧号退役、审计在位', async () => {
  const r = await submitTask({ text: '# A 任务\n正文', board: board.id, project: repoA.key });
  const oldId = r.task.id;
  const aKey = svc.normalizeCwd(dirA).key;
  const topicA = db().get('SELECT id FROM topics WHERE key = :k', { k: aKey });
  const before = db().get('SELECT id, seq, round, status, body FROM tasks WHERE repo_topic_id = :t AND seq = :s', {
    t: topicA.id,
    s: oldId,
  });
  const linksBefore = db().get('SELECT count(*) AS c FROM task_links').c;

  const upd = await updateAction.run({ id: oldId, cwd: dirA, project: repoB.key });
  assert.equal(upd.moved, true, '归属变了必须搬家');

  const bKey = svc.normalizeCwd(dirB).key;
  const topicB = db().get('SELECT id FROM topics WHERE key = :k', { k: bKey });
  const after = db().get('SELECT id, round, status, body, ext FROM tasks WHERE repo_topic_id = :t AND seq = :s', {
    t: topicB.id,
    s: upd.task.id,
  });
  assert.ok(after, '任务落在目标队列');

  assert.equal(after.id, before.id, 'rowid 不变——子记录与谱系边自动跟行走');
  assert.equal(after.round, before.round, '同一轮换了队列，round 不变');
  assert.equal(after.status, before.status, '状态原样（不再 cancelled tombstone）');
  assert.equal(after.body, before.body, '正文原样');
  assert.ok(
    !db().get('SELECT 1 FROM tasks WHERE repo_topic_id = :t AND seq = :s', { t: topicA.id, s: oldId }),
    '旧号在源队列退役',
  );
  assert.equal(db().get('SELECT count(*) AS c FROM task_links').c, linksBefore, '不写 task_links——搬队列不是派生');
  assert.deepEqual(inboundLinkTypes(bKey, upd.task.id), [], '新地址没有任何谱系边');

  const ext = JSON.parse(after.ext);
  assert.equal(ext.ext_move_from.key, aKey, 'ext_move_from 记来源队列');
  assert.equal(ext.ext_move_from.seq, oldId, 'ext_move_from 记来源 seq');

  // 源队列里查旧号：任务已不存在（不再有 tombstone 可查）
  await assert.rejects(() => svc.getTask({ cwd: dirA, id: oldId }), /没有 #/);
});

test('对照：反馈写 feedback 边，计一轮、取代旧任务、round +1', async () => {
  const r = await submitTask({ text: '# 另一条\n正文', board: board.id, project: repoA.key });
  const oldId = r.task.id;
  const aKey = svc.normalizeCwd(dirA).key;

  const re = await feedbackAction.run({ id: oldId, cwd: dirA, feedback: '这里不对', kind: 'feedback' });
  assert.equal(re.kind, 'feedback');

  assert.deepEqual(inboundLinkTypes(aKey, oldId), ['feedback'], '反馈的边类型是 feedback');

  const oldTask = await svc.getTask({ cwd: dirA, id: oldId });
  assert.equal(oldTask.childRoundCount, 1, '反馈派生的是下一轮');
  assert.ok(oldTask.supersededBy != null, '旧任务被取代，supersededBy 指向新任务');
  assert.equal(re.task.round, Number(oldTask.round) + 1, '新一轮 round +1');
});

test('评论是反馈域里不计轮次的旁支：type=comment', async () => {
  const r = await submitTask({ text: '# 评论对象\n正文', board: board.id, project: repoA.key });
  const oldId = r.task.id;
  const aKey = svc.normalizeCwd(dirA).key;

  await feedbackAction.run({ id: oldId, cwd: dirA, feedback: '一处批注', kind: 'comment', quote: '正文' });

  assert.deepEqual(inboundLinkTypes(aKey, oldId), ['comment']);
  const oldTask = await svc.getTask({ cwd: dirA, id: oldId });
  assert.equal(oldTask.childRoundCount, 0, '评论是旁支，旧任务照旧是链尖');
  assert.equal(oldTask.status !== 'cancelled', true, '评论不取消父任务');
});
