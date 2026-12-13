// 轮次上下文 = **一个段**（`round`），模板内按派生 kind 分支（2026-12-03）。
// 三种 kind 是同一份 chainBrief 数据的三种写法，分支下面是共享段（完成总结 → 父轮原文 → 任务树收尾）——
// 所以变量只声明一次、只渲染一次，不再有「三份 schema 各描述一半」的漂移。
//
// 本文件锁三件事：
//   1. kind 分支互不串台；move / 第 1 轮不出段；
//   2. **旧段兼容**：id 从 `rounds` 改成 `round` 后，用户给旧段定制过的模板要能沿用；
//   3. 共享段对三种 kind 都出（同一段只出现一次）。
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

const parent = { id: 8, round: 2, title: '父任务', summary: '已收口', text: '父正文' };
const rootText = '任务树（完整的任务关系，● 是当前这一轮）：\n○ #1《根》第 1 轮\n└─ ○ #8《父任务》第 2 轮（反馈）';

test('一个段：三种 kind 走各自分支，任务树只出现一次', async () => {
  const cases = [
    { kind: 'feedback', id: 9, round: 3, own: '这一轮是第 3 轮', others: ['提的评论', '的副本'] },
    { kind: 'comment', id: 14, round: 5, own: '提的评论', others: ['这一轮是第', '的副本'] },
    { kind: 'fork', id: 21, round: 2, own: '的副本', others: ['这一轮是第', '提的评论'] },
  ];
  for (const c of cases) {
    const text = await composeGet({
      task: { id: c.id, round: c.round, text: '# T' },
      rounds: { round: c.round, kind: c.kind, parent, root: { id: 1, round: 1, title: '根' }, rootText },
    });
    assert.equal(text.split('<nx-kv.round>').length - 1, 1, `${c.kind}：整段只出一次`);
    assert.ok(text.includes(c.own), `${c.kind}：走自己的分支`);
    for (const other of c.others) assert.ok(!text.includes(other), `${c.kind}：不串到「${other}」`);
    assert.ok(text.includes('任务树（完整的任务关系'), `${c.kind}：任务树输出整棵树`);
    assert.ok(
      text.indexOf('任务树（完整的任务关系') > Math.max(text.indexOf('做完后的总结'), text.indexOf('任务链上还有哪些节点')),
      `${c.kind}：任务树收尾在总结/链命令之后`,
    );
  }

  const moved = await composeGet({
    task: { id: 20, round: 2, text: '# T' },
    rounds: { round: 2, kind: 'move', parent: { id: 19, round: 2, title: 'T', summary: '' }, root: null },
  });
  assert.ok(!moved.includes('nx-kv.round'), '退役 kind（move，v28 搬队列不写边）fail-closed 不出段');

  const first = await composeGet({ task: { id: 5, round: 1, text: '# T' } });
  assert.ok(!first.includes('nx-kv.round'), '第 1 轮不出轮次上下文');
});

test('旧段 `rounds` 的自定义模板沿用到 round（新段没自定义时）', async () => {
  upsertTemplate({ segment: 'rounds', name: '旧段自定义', text: '旧段自定义正文 {{task.id}}' });
  const id = segmentTemplatesOf('rounds').items.find((t) => t.name === '旧段自定义').id;
  activateTemplate('rounds', id);

  const plugins = buildPlugins('get');
  const round = plugins.find((p) => p.id === 'round');
  assert.equal(round.get(), '旧段自定义正文 {{task.id}}', '旧段定制被新段沿用');
});

test('旧段只是「复制内置没改过」→ 仍跟随新内置（不锁死在旧文案）', () => {
  upsertTemplate({ segment: 'rounds', name: '复制内置', text: LEGACY_ROUNDS_BUILTIN });
  const id = segmentTemplatesOf('rounds').items.find((t) => t.name === '复制内置').id;
  activateTemplate('rounds', id);

  const plugins = buildPlugins('get');
  const round = plugins.find((p) => p.id === 'round');
  // get() 给的是**生效模板**：无自定义时 = 类内新内置（不是空串）。
  assert.notEqual(round.get(), LEGACY_ROUNDS_BUILTIN, '不锁死在旧文案');
  assert.ok(round.get().includes('rounds.kind'), '跟随新内置（带 kind 守卫的新文案）');
});
