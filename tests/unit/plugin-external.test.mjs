// 外部插件发现：NX_KV_PLUGIN_DIRS 指向的插件包应被 loadPlugins 加载，
// client/style 资产能解析，内置插件 id 优先。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';

function writeExternalPlugin(root, id, options = {}) {
  const dir = join(root, options.dirName || `plugin-${id}`);
  mkdirSync(join(dir, 'dist', 'server'), { recursive: true });
  mkdirSync(join(dir, 'dist', 'client'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      {
        name: options.packageName || `nx-kv-${id}`,
        version: '0.0.1',
        type: 'module',
        nxkv: {
          api: '^1',
          server: 'dist/server/index.js',
          client: 'dist/client/client.js',
          style: 'dist/client/style.css',
        },
      },
      null,
      2,
    ),
    'utf8',
  );
  writeFileSync(
    join(dir, 'dist', 'server', 'index.js'),
    `export default { id: ${JSON.stringify(id)}, version: '0.0.1', api: '^1', name: '外部示例', ` +
      `order: 50, defaultEnabled: true, entries() { return []; }, buildDraft() { throw new Error('no'); } };\n`,
    'utf8',
  );
  writeFileSync(join(dir, 'dist', 'client', 'client.js'), '/* client */\n', 'utf8');
  writeFileSync(join(dir, 'dist', 'client', 'style.css'), '/* style */\n', 'utf8');
  return dir;
}

test('外部插件：NX_KV_PLUGIN_DIRS 加载、资产解析、内置 id 优先', async () => {
  const s = await createTestStore();
  const oldDirs = process.env.NX_KV_PLUGIN_DIRS;
  try {
    const pluginDir = writeExternalPlugin(s.dir, 'ext-demo');
    process.env.NX_KV_PLUGIN_DIRS = pluginDir;

    const registry = await import('../../src/modules/plugin/registry.ts');
    const assets = await import('../../src/modules/plugin/assets.ts');
    registry.resetPluginCache();
    const loaded = await registry.loadPlugins();
    const hit = loaded.find((l) => l.plugin?.id === 'ext-demo');
    assert.ok(hit, '外部插件应被加载');
    assert.equal(hit.info.external, true);
    assert.match(hit.info.source, /^env:/);

    const info = await registry.packageInfoOf('ext-demo');
    assert.equal(info?.dir, pluginDir);
    const asset = await assets.resolvePluginAsset('ext-demo', 'client.js');
    assert.ok(asset, 'client.js 资产可解析');
    assert.match(asset.file.replace(/\\/g, '/'), /dist\/client\/client\.js$/);

    // 内置优先：外部登记一个同名 id，只保留内置那份。
    const conflictDir = writeExternalPlugin(s.dir, 'skill-ref', { dirName: 'plugin-conflict' });
    process.env.NX_KV_PLUGIN_DIRS = `${pluginDir};${conflictDir}`;
    registry.resetPluginCache();
    const loaded2 = await registry.loadPlugins();
    const skillRefs = loaded2.filter((l) => l.plugin?.id === 'skill-ref');
    assert.equal(skillRefs.length, 1, 'id 冲突时只保留一份');
    assert.equal(skillRefs[0].info.external, false, '内置插件优先');
    assert.ok(
      loaded2.some((l) => l.error.includes('已被内置或其他插件占用')),
      '被跳过的外部插件给出错误说明',
    );
  } finally {
    if (oldDirs === undefined) delete process.env.NX_KV_PLUGIN_DIRS;
    else process.env.NX_KV_PLUGIN_DIRS = oldDirs;
    const registry = await import('../../src/modules/plugin/registry.ts');
    registry.resetPluginCache();
    s.reset();
  }
});
