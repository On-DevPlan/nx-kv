// plugin add / remove：来源分类、目录登记、注册表读写（不触网）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';

function writePlugin(root, name = 'nx-kv-demo') {
  const dir = join(root, name);
  mkdirSync(join(dir, 'dist', 'server'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      {
        name,
        version: '0.0.1',
        type: 'module',
        nxkv: { api: '^1', server: 'dist/server/index.js' },
      },
      null,
      2,
    ),
    'utf8',
  );
  writeFileSync(
    join(dir, 'dist', 'server', 'index.js'),
    `export default { id: 'demo-ext', version: '0.0.1', api: '^1', name: 'Demo', order: 50, ` +
      `defaultEnabled: true, entries() { return []; }, buildDraft() { throw new Error('no'); } };\n`,
    'utf8',
  );
  return dir;
}

test('plugin add：来源分类（目录 / npm / github）', async () => {
  const s = await createTestStore();
  try {
    const install = await import('../../src/modules/plugin/install.ts');
    const dir = writePlugin(s.dir);
    assert.deepEqual(install.classifySource(dir), { kind: 'dir', value: dir });
    assert.deepEqual(install.classifySource('npm:nx-kv-db'), { kind: 'npm', value: 'nx-kv-db' });
    assert.deepEqual(install.classifySource('nx-kv-db'), { kind: 'npm', value: 'nx-kv-db' });
    assert.deepEqual(install.classifySource('github:On-DevPlan/nx-kv-db'), {
      kind: 'git',
      value: 'https://github.com/On-DevPlan/nx-kv-db.git',
    });
    assert.throws(() => install.classifySource(''), /用法/);
  } finally {
    s.reset();
  }
});

test('plugin add：目录登记 → 注册表 → 加载 → remove 注销', async () => {
  const s = await createTestStore();
  const oldDirs = process.env.NX_KV_PLUGIN_DIRS;
  try {
    const dir = writePlugin(s.dir);
    const install = await import('../../src/modules/plugin/install.ts');
    const external = await import('../../src/modules/plugin/external.ts');
    const registry = await import('../../src/modules/plugin/registry.ts');

    const added = await install.addExternalPlugin(dir, { noBuild: true });
    assert.equal(added.package, 'nx-kv-demo');
    assert.equal(added.id, 'demo-ext');
    assert.equal(added.error, '');

    const records = external.readExternalRecords();
    assert.equal(records.length, 1);
    assert.equal(records[0].dir, dir);

    registry.resetPluginCache();
    const loaded = await registry.loadPlugins();
    assert.ok(loaded.some((l) => l.plugin?.id === 'demo-ext' && l.info.external), '登记后能加载');

    await install.removeExternalPlugin('nx-kv-demo');
    assert.equal(external.readExternalRecords().length, 0);
    registry.resetPluginCache();
    const after = await registry.loadPlugins();
    assert.equal(after.some((l) => l.plugin?.id === 'demo-ext'), false, '注销后不再加载');
  } finally {
    if (oldDirs === undefined) delete process.env.NX_KV_PLUGIN_DIRS;
    else process.env.NX_KV_PLUGIN_DIRS = oldDirs;
    const registry = await import('../../src/modules/plugin/registry.ts');
    registry.resetPluginCache();
    s.reset();
  }
});
