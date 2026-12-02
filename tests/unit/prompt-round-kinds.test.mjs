// 轮次上下文按派生 kind 分策略（2026-12-02）：三种派生边的正文形态不同，
// 提示策略不能混用——round.reopen / round.comment / round.fork 各一段。
//
// 本文件锁两件事：
//   1. 段拆分与触发条件（正文形态不同 → 出不同段；move 不出段；第 1 轮不出段）；
//   2. **旧段兼容**：段 id 从 `rounds` 改成 `round.reopen` 后，用户给旧段定制过的
//      模板要能沿用（新段没自定义时回落旧段那份；只是复制内置没改过的仍跟随新内置）。
//
// 模板用户层落 settings 表，隔离靠 NX_KV_HOME（APP_DIR 在模块加载时固化）——
// 必须在动态 import 之前设置。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'nx-kv-roundkind-'));
process.env.NX_KV_HOME = join(root, 'home');

const { buildPlugins } = await import('../../src/modules/promptplug/factory.js');
const { compose } = await import('../../src/modules/promptplug/compose.js');
const { upsertTemplate, activateTemplate, segmentTemplatesOf } = await import('../../src/modules/promptplug/template-store.js');
const { LEGACY_ROUNDS_BUILTIN } = await import('../../src/modules/promptplug/plugins/rounds.js');

const composeGet = async (seed) => {
  const plugins = buildPlugins('get');
  return compose({ plugins, group: 'get', seed });
};

test('三种派生边各出各的段，互不串台', async () => {
  const reopen = await composeGet({
    task: { id: 9, round: 3, text: '# T' },
    rounds: { round: 3, kind: 'reopen', parent: { id: 8, round: 2, title: 'T', summary: 's' }, root: null },
  });
  assert.ok(reopen.includes('<nx-kv.round.reopen>'), '反馈轮出 reopen 段');
  assert.ok(!reopen.includes('nx-kv.round.comment'), '不串到 comment 段');

  const comment = await composeGet({
    task: { id: 14, round: 5, text: '# T' },
    rounds: { round: 5, kind: 'comment', parent: { id: 8, round: 4, title: 'T', summary: 's' }, root: null },
  });
  assert.ok(comment.includes('<nx-kv.round.comment>'), '评论旁支出 comment 段');
  assert.ok(!comment.includes('nx-kv.round.reopen'), '不串到 reopen 段');

  const fork = await composeGet({
    task: { id: 21, round: 2, text: '# T' },
    rounds: { round: 2, kind: 'fork', parent: { id: 8, round: 1, title: 'T', summary: '' }, root: null },
  });
  assert.ok(fork.includes('<nx-kv.round.fork>'), '分支副本出 fork 段');

  const moved = await composeGet({
    task: { id: 20, round: 2, text: '# T' },
    rounds: { round: 2, kind: 'move', parent: { id: 19, round: 2, title: 'T', summary: '' }, root: null },
  });
  assert.ok(!moved.includes('nx-kv.round'), '搬队列不出轮次上下文');
});

test('旧段 `rounds` 的自定义模板沿用到 round.reopen（新段没自定义时）', async () => {
  upsertTemplate({ segment: 'rounds', name: '旧段自定义', text: '旧段自定义正文 {{task.id}}' });
  const id = segmentTemplatesOf('rounds').items.find((t) => t.name === '旧段自定义').id;
  activateTemplate('rounds', id);

  const plugins = buildPlugins('get');
  const roundReopen = plugins.find((p) => p.id === 'round.reopen');
  assert.equal(roundReopen.get(), '旧段自定义正文 {{task.id}}', '旧段定制被新段沿用');
});

test('旧段只是「复制内置没改过」→ 仍跟随新内置（不锁死在旧文案）', () => {
  upsertTemplate({ segment: 'rounds', name: '复制内置', text: LEGACY_ROUNDS_BUILTIN });
  const id = segmentTemplatesOf('rounds').items.find((t) => t.name === '复制内置').id;
  activateTemplate('rounds', id);

  const plugins = buildPlugins('get');
  const roundReopen = plugins.find((p) => p.id === 'round.reopen');
  // get() 给的是**生效模板**：无自定义时 = 类内新内置（不是空串）。
  assert.notEqual(roundReopen.get(), LEGACY_ROUNDS_BUILTIN, '不锁死在旧文案');
  assert.ok(roundReopen.get().includes('rounds.kind'), '跟随新内置（带 kind 守卫的新文案）');
});
