// #226：删除任务一次只出一条反馈——有 5 秒撤回窗时不再叠一条「已删除」toast。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notifyDeleted } from '../../src/web/frontend/components/task-panel/delete-feedback.js';

const item = { title: '未命名任务', restore: async () => {} };

test('notifyDeleted：撤回窗在场时只调撤回窗，不再弹 toast', () => {
  const calls = [];
  let got = null;
  notifyDeleted(
    (it) => {
      calls.push('undo');
      got = it;
    },
    item,
    () => calls.push('toast'),
  );
  assert.deepEqual(calls, ['undo'], '同一次删除只应出一条反馈');
  assert.equal(got, item, '撤回窗拿到原始 item');
});

test('notifyDeleted：没有撤回窗时才退回普通 toast', () => {
  const calls = [];
  notifyDeleted(undefined, item, () => calls.push('toast'));
  notifyDeleted(null, item, () => calls.push('toast'));
  assert.deepEqual(calls, ['toast', 'toast'], '缺省撤回能力时仍保留删除反馈');
});
