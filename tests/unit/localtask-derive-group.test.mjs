// 派生（feedback / comment）继承组归属——组里的任务派生后仍在组里。
//
// 「组评论不生效」的根因：deriveFeedback 落新任务时**没带 groupTopicId**，
// 组里的任务一派生就掉出组（组页面按 group_topic_id 关联，派生出来的那条不在）。
// 规则与 relocateTask 同一条：moveTo 带组就用新组，否则组归属跟着活走；
// 纯仓库任务不凭空造组。
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const sb = mkdtempSync(join(tmpdir(), 'nx-kv-derive-group-'));
process.env.NX_KV_REPOS_STORE = join(sb, 'repos.json');
process.env.NX_KV_LOCALTASK_STORE = join(sb, 'localtasks.json');
process.env.NX_KV_DOCS_DIR = join(sb, 'docs');
process.env.NX_KV_WORKFLOW_STORE = join(sb, 'workflows');

const repos = await import('../../src/modules/repos/service.js');
const boards = await import('../../src/modules/repos/boards.js');
const mod = (await import('../../src/modules/localtask/index.js')).default;
const feedbackAction = mod.actions.find((a) => a.id === 'localtask.feedback');
const { submitTask } = await import('../../src/modules/localtask/lifecycle/add.js');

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
const board = await boards.createBoard({ name: '派生继承组', desc: '' });
await boards.assignRepo({ key: repoA.key, board: board.id });

test('组里的任务 comment 派生：派生任务继承组归属（组页面能看到）', async () => {
  const r = await submitTask({ text: '# 组里的任务\n正文', board: board.id, project: repoA.key });
  assert.ok(r.task.groupTopicId, '前置：父任务有组归属');

  const res = await feedbackAction.run({ id: r.task.id, cwd: dirA, kind: 'comment', feedback: '一处批注' });
  assert.equal(res.status, 'ok');
  assert.equal(res.task.groupTopicId, r.task.groupTopicId, '评论派生继承组归属');
});

test('组里的任务 feedback 派生：同样继承组归属', async () => {
  const r = await submitTask({ text: '# 组里的任务 2\n正文', board: board.id, project: repoA.key });
  const res = await feedbackAction.run({ id: r.task.id, cwd: dirA, kind: 'feedback', feedback: '再改一次' });
  assert.equal(res.task.groupTopicId, r.task.groupTopicId, '反馈派生继承组归属');
});

test('纯仓库任务派生：不会凭空造组', async () => {
  const r = await submitTask({ text: '# 仓库任务\n正文', project: repoB.key });
  assert.ok(!r.task.groupTopicId, '前置：父任务没有组归属');
  const res = await feedbackAction.run({ id: r.task.id, cwd: dirB, kind: 'comment', feedback: '一点意见' });
  assert.ok(!res.task.groupTopicId, '派生任务也没有组归属');
});
