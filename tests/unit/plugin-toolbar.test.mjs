// 插件工具区动作（toolbar 生命周期点）：声明聚合 → 宿主唯一键 → 非法声明与抛错的处理。
//
// 用外部插件包当被测实现（NX_Kv_PLUGIN_DIRS 指向临时目录），与 plugin-external 同款做法。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';

/** 写一个外部插件包（server 产物里带 toolbar 声明）。 */
function writePlugin(root, id, { toolbar, order = 50 } = {}) {
  const dir = join(root, `plugin-${id}`);
  mkdirSync(join(dir, 'dist', 'server'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      { name: `nx-kv-${id}`, version: '0.0.1', type: 'module', nxkv: { api: '^1', server: 'dist/server/index.js' } },
      null,
      2,
    ),
    'utf8',
  );
  writeFileSync(
    join(dir, 'dist', 'server', 'index.js'),
    `export default { id: ${JSON.stringify(id)}, version: '0.0.1', api: '^1', name: '示例插件', ` +
      `order: ${order}, defaultEnabled: true, toolbar: ${toolbar} };\n`,
    'utf8',
  );
  return dir;
}

test('plugin.toolbar：声明聚合成宿主唯一键；非法声明与抛错的插件被跳过（不影响其它）', async () => {
  const s = await createTestStore();
  const oldDirs = process.env.NX_KV_PLUGIN_DIRS;
  try {
    const root = join(s.dir, 'plugins');
    // 正常插件：声明一项 topic + task 作用域的动作。
    writePlugin(root, 'ok-plugin', {
      order: 10,
      toolbar: `() => [{ id: 'claim', label: '领取任务', description: '去 Orca 领活', icon: 'refresh', scopes: ['topic', 'task'], rpc: 'claim' }]`,
    });
    // 非法声明：缺 rpc。
    writePlugin(root, 'bad-plugin', {
      order: 20,
      toolbar: `() => [{ id: 'x', label: '缺 rpc', scopes: ['topic'] }]`,
    });
    // 抛错的插件。
    writePlugin(root, 'boom-plugin', {
      order: 30,
      toolbar: `() => { throw new Error('炸了'); }`,
    });
    process.env.NX_KV_PLUGIN_DIRS = root;

    const registry = await import('../../src/modules/plugin/registry.ts');
    const host = await import('../../src/modules/plugin/host.ts');
    const { listToolbarActions } = await import('../../src/modules/plugin/toolbar.ts');
    try {
      registry.resetPluginCache();
      host.resetActivation();
      const { actions, warnings } = await listToolbarActions({});

      const hit = actions.find((a) => a.id === 'ok-plugin:claim');
      assert.ok(hit, '正常插件的动作应被聚合');
      assert.equal(hit.pluginId, 'ok-plugin');
      assert.equal(hit.label, '领取任务');
      assert.equal(hit.description, '去 Orca 领活');
      assert.equal(hit.icon, 'refresh');
      assert.deepEqual(hit.scopes, ['topic', 'task']);
      assert.equal(hit.rpc, 'claim');

      assert.equal(actions.some((a) => a.pluginId === 'bad-plugin'), false, '非法声明的插件被跳过');
      assert.ok(warnings.some((w) => w.includes('bad-plugin')), '非法声明记一条 warning');
      assert.equal(actions.some((a) => a.pluginId === 'boom-plugin'), false, '抛错的插件被跳过');
      assert.ok(warnings.some((w) => w.includes('boom-plugin')), '抛错记一条 warning');
    } finally {
      registry.resetPluginCache();
      host.resetActivation();
    }
  } finally {
    if (oldDirs === undefined) delete process.env.NX_KV_PLUGIN_DIRS;
    else process.env.NX_KV_PLUGIN_DIRS = oldDirs;
    s.reset();
  }
});

test('plugin.toolbar：action 走 HTTP 路由（GET /api/plugins/toolbar）', async () => {
  const s = await createTestStore();
  try {
    const { PluginToolbarAction } = await import('../../src/modules/plugin/actions/plugin-toolbar.ts');
    const { container } = await import('../../src/runtime/container.ts');
    const out = await new PluginToolbarAction(container).run({});
    assert.ok(Array.isArray(out.actions), '返回动作列表');
    assert.ok(Array.isArray(out.warnings), '返回告警列表');
  } finally {
    s.reset();
  }
});
