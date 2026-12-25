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
