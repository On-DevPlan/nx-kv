// 插件中心：hook UI 点位枚举 + 逐点位显隐开关（不影响插件全局启用状态）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

test('plugin hooks：listPlugins 枚举 dock 点位，setPluginHookVisible 只改点位显隐', async () => {
  const s = await createTestStore();
  try {
    const host = await import('../../src/modules/plugin/host.ts');

    const before = await host.listPlugins();
    const taskTpl = before.find((p) => p.id === 'task-template');
    const dirAnn = before.find((p) => p.id === 'dir-annotate');
    assert.ok(taskTpl?.hooks?.some((h) => h.key === 'dock:templates'), 'task-template 暴露 dock:templates');
    assert.ok(dirAnn?.hooks?.some((h) => h.key === 'dock:requirements'), 'dir-annotate 暴露 dock:requirements');
    assert.deepEqual(dirAnn?.hiddenHooks, []);

    // 隐藏 dir-annotate 的 dock 点位：插件仍然启用，只有 hiddenHooks 多一项。
    const off = await host.setPluginHookVisible('dir-annotate', 'dock:requirements', false);
    assert.deepEqual(off.hiddenHooks, ['dock:requirements']);
    const after = await host.listPlugins();
    const dirAnn2 = after.find((p) => p.id === 'dir-annotate');
    assert.equal(dirAnn2?.enabled, true, '逐点位开关不改插件全局启用状态');
    assert.deepEqual(dirAnn2?.hiddenHooks, ['dock:requirements']);
    assert.deepEqual(after.find((p) => p.id === 'task-template')?.hiddenHooks, [], '不影响其它插件');

    // 重新显示 → 恢复空列表。
    const on = await host.setPluginHookVisible('dir-annotate', 'dock:requirements', true);
    assert.deepEqual(on.hiddenHooks, []);
    assert.deepEqual((await host.listPlugins()).find((p) => p.id === 'dir-annotate')?.hiddenHooks, []);

    // 非法 hook key 拒绝；未知插件拒绝。
    await assert.rejects(
      () => host.setPluginHookVisible('dir-annotate', 'bad hook', false),
      /非法 hook 点位/,
    );
    await assert.rejects(
      () => host.setPluginHookVisible('no-such-plugin', 'dock:x', false),
      /没有插件/,
    );
  } finally {
    s.reset();
  }
});

test('plugin hooks：新建页入口（pretask）也按点位枚举，隐藏后从入口列表消失', async () => {
  const s = await createTestStore();
  try {
    const host = await import('../../src/modules/plugin/host.ts');

    const plugins = await host.listPlugins();
    const taskTpl = plugins.find((p) => p.id === 'task-template');
    const dirAnn = plugins.find((p) => p.id === 'dir-annotate');
    assert.ok(taskTpl?.hooks?.some((h) => h.key === 'pretask:ref' && h.kind === 'pretask'), 'task-template 暴露 pretask:ref');
    assert.ok(dirAnn?.hooks?.some((h) => h.key === 'pretask:open' && h.kind === 'pretask'), 'dir-annotate 暴露 pretask:open');

    // 显式配置默认入口 → 该入口被 Hook UI 隐藏后默认失效（不回落）。
    await host.setDefaultEntry('topic:probe', 'task-template:ref');
    const before = await host.listEntries({ topicKey: 'probe' });
    assert.equal(before.defaultEntryId, 'task-template:ref');

    const off = await host.setPluginHookVisible('task-template', 'pretask:ref', false);
    assert.deepEqual(off.hiddenHooks, ['pretask:ref']);

    const listed = await host.listEntries({ topicKey: 'probe' });
    assert.equal(listed.entries.some((e) => e.id === 'task-template:ref'), false, '隐藏后普通入口列表不出现');
    assert.equal(listed.defaultEntryId, '', '默认入口不再生效');
    const admin = await host.listEntries({ topicKey: 'probe', all: true });
    const row = admin.entries.find((e) => e.id === 'task-template:ref');
    assert.equal(row?.hookHidden, true, 'all=true 标出 hookHidden');
    assert.equal(row?.visible, true, '按 scope 的可见性不被改写');
    assert.deepEqual(
      (await host.listPlugins()).find((p) => p.id === 'dir-annotate')?.hiddenHooks,
      [],
      '其它插件不受影响',
    );

    // 重新显示 → 入口与默认项恢复。
    await host.setPluginHookVisible('task-template', 'pretask:ref', true);
    const restored = await host.listEntries({ topicKey: 'probe' });
    assert.ok(restored.entries.some((e) => e.id === 'task-template:ref'));
    assert.equal(restored.defaultEntryId, 'task-template:ref');
  } finally {
    s.reset();
  }
});
