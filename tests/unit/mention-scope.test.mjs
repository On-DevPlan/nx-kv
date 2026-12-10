import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tasksForScope } from '../../src/web/frontend/modules/md/mention-scope.js';

const rows = [
  {
    key: 't_repo',
    repo: { key: 'github.com/x/one' },
    tasks: [
      { id: 1, rowId: 101, text: '# 一号' },
      { id: 2, rowId: 102, text: '# 二号', deletedAt: '2026-01-01' },
      { id: 3, rowId: 103, text: '# 组任务', boardMark: 'b_g' },
    ],
  },
  { key: 't_other', repo: { key: 'local/other' }, tasks: [{ id: 1, rowId: 201, text: '# 别的' }] },
];

const boards = [
  { id: 'b_g', key: 'group/g', name: '组', repos: [{ key: 'github.com/x/one' }] },
];

test('tasksForScope：topicKey 直取该队列，排除软删与本任务', () => {
  const out = tasksForScope(rows, boards, { topicKey: 't_repo', excludeTaskId: 1 });
  assert.deepEqual(out.map((t) => t.id), [3]);
  assert.equal(out[0].taskId, 103);
  assert.equal(out[0].topicKey, 't_repo');
});

test('tasksForScope：repoKey 回落到该仓库队列', () => {
  const out = tasksForScope(rows, boards, { repoKey: 'github.com/x/one' });
  assert.deepEqual(out.map((t) => t.id), [1, 3]);
});

test('tasksForScope：组范围只取成员仓库里带组标记的任务', () => {
  const out = tasksForScope(rows, boards, { groupKey: 'b_g' });
  assert.deepEqual(out.map((t) => t.id), [3]);
});

test('tasksForScope：无范围返回空', () => {
  assert.deepEqual(tasksForScope(rows, boards, undefined), []);
});