// 外部插件的 npm 来源：探测注入（不触网）→ 登记 npm 来源 → 版本对齐 → 更新 / 卸载边界。
//
// 全文件共用一个临时 store：core/paths.ts 的 APP_DIR 是 import 时定下的模块常量，
// 同一进程里换第二个 store 会让「安装根」指向已删除的旧目录。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';

function writePlugin(root, { name = 'nx-kv-demo', id = 'demo-ext', version = '0.0.1' } = {}) {
  const dir = join(root, name);
  mkdirSync(join(dir, 'dist', 'server'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      {
        name,
        version,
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
    `export default { id: ${JSON.stringify(id)}, version: ${JSON.stringify(version)}, api: '^1', name: 'Demo', order: 50, ` +
      `defaultEnabled: true, entries() { return []; }, buildDraft() { throw new Error('no'); } };\n`,
    'utf8',
  );
  return dir;
}

const hit = (version) => async (pkg) => ({ package: pkg, version, error: '', notFound: false });
const miss = (notFound = true) => async (pkg) => ({
  package: pkg,
  version: '',
  error: notFound ? `npm 上没有包「${pkg}」` : '网络超时',
  notFound,
});

test('npm 来源：登记 / 对齐 / 更新 / 卸载边界', async (t) => {
  const s = await createTestStore();
  try {
    const install = await import('../../src/modules/plugin/install.ts');
    const external = await import('../../src/modules/plugin/external.ts');
    const registry = await import('../../src/modules/plugin/registry.ts');
    const npm = await import('../../src/modules/plugin/npm.ts');
    const host = await import('../../src/modules/plugin/host.ts');
    const rowOf = async (id) => (await host.listPlugins()).find((p) => p.id === id);
    const recOf = (name) => external.readExternalRecords().find((r) => r.package === name);

    await t.test('纯判定：来源前缀 / 版本对齐 / 非法包名', async () => {
      assert.equal(npm.sourceKindOf('npm:nx-kv-db'), 'npm');
      assert.equal(npm.sourceKindOf('dir:C:\\x'), 'dir');
      assert.equal(npm.remoteStateOf('1.2.3', '1.2.3'), 'aligned');
      assert.equal(npm.remoteStateOf('1.2.3', '1.3.0'), 'outdated');
      assert.equal(npm.remoteStateOf('2.0.0', '1.9.9'), 'ahead');
      assert.equal(npm.remoteStateOf('', '1.0.0'), 'unknown');
      assert.equal(npm.remoteStateOf('1.0.0', ''), 'unknown');
      const bad = await npm.probeNpm('not a package');
      assert.equal(bad.version, '');
      assert.match(bad.error, /不是合法的 npm 包名/);
    });

    await t.test('check：登记 npm 来源 → 清单显示对齐状态 → 404 注销 → 网络失败保留', async () => {
      await install.addExternalPlugin(writePlugin(s.dir), { noBuild: true });
      let row = await rowOf('demo-ext');
      assert.equal(row.external, true);
      assert.equal(row.sourceKind, 'dir');
      assert.equal(row.npmPackage, '');
      assert.equal(row.remoteState, 'unknown', '未检查时远端未知');
      assert.equal(row.canRemove, true);
      assert.equal(row.canUpdate, false, '目录来源不走 npm 更新');

      // 远端更新 → 登记 npm 来源，标出落后。
      npm.setNpmProbeForTest(hit('0.0.2'));
      let rows = await npm.checkExternalPlugins({ force: true });
      assert.equal(rows.length, 1);
      assert.equal(rows[0].registered, true);
      assert.equal(rows[0].npm.package, 'nx-kv-demo');
      assert.equal(recOf('nx-kv-demo').npm.version, '0.0.2');
      row = await rowOf('demo-ext');
      assert.equal(row.npmPackage, 'nx-kv-demo');
      assert.equal(row.remoteVersion, '0.0.2');
      assert.equal(row.remoteState, 'outdated');

      // 远端与本机一致 → 已对齐。
      npm.setNpmProbeForTest(hit('0.0.1'));
      await npm.checkExternalPlugins({ force: true });
      assert.equal((await rowOf('demo-ext')).remoteState, 'aligned');

      // 包不在 npm 上 → 注销来源。
      npm.setNpmProbeForTest(miss(true));
      await npm.checkExternalPlugins({ force: true });
      assert.equal(recOf('nx-kv-demo').npm, undefined);
      row = await rowOf('demo-ext');
      assert.equal(row.npmPackage, '');
      assert.equal(row.remoteState, 'unknown');

      // 网络类失败保留已登记的来源。
      npm.setNpmProbeForTest(hit('0.0.2'));
      await npm.checkExternalPlugins({ force: true });
      npm.setNpmProbeForTest(miss(false));
      rows = await npm.checkExternalPlugins({ force: true });
      assert.equal(rows[0].npm.version, '0.0.2');
      assert.match(rows[0].error, /网络超时/);
    });

    await t.test('更新：npm 安装的插件落后时可更新；非 npm 来源拒绝', async () => {
      // 手工落一条 npm 来源的登记（不真跑 npm install）。
      const dir = writePlugin(join(s.appDir, 'plugins', 'node_modules'), {
        name: 'nx-kv-npm',
        id: 'npm-ext',
      });
      external.upsertExternalRecord({
        package: 'nx-kv-npm',
        dir,
        source: 'npm:nx-kv-npm',
        addedAt: new Date().toISOString(),
      });
      registry.resetPluginCache();
      npm.setNpmProbeForTest(hit('0.0.2'));
      await npm.checkExternalPlugins({ force: true });
      const row = await rowOf('npm-ext');
      assert.equal(row.sourceKind, 'npm');
      assert.equal(row.remoteState, 'outdated');
      assert.equal(row.canUpdate, true);
      assert.equal(row.canRemove, true);

      const other = writePlugin(join(s.dir, 'other'), { name: 'nx-kv-other', id: 'other-ext' });
      external.upsertExternalRecord({
        package: 'nx-kv-other',
        dir: other,
        source: `dir:${other}`,
        addedAt: new Date().toISOString(),
      });
      await assert.rejects(() => install.updateExternalPlugin('nx-kv-other'), /不是 npm 安装的/);
      await assert.rejects(() => install.updateExternalPlugin('不存在的插件'), /没有登记为/);
      registry.resetPluginCache();
    });

    await t.test('卸载：purge=auto 根外只注销；根内才删目录', async () => {
      const outside = writePlugin(join(s.dir, 'rm-out'), { name: 'nx-kv-rm1', id: 'rm1-ext' });
      external.upsertExternalRecord({
        package: 'nx-kv-rm1',
        dir: outside,
        source: `dir:${outside}`,
        addedAt: new Date().toISOString(),
      });
      let out = await install.removeExternalPlugin('nx-kv-rm1', { purge: 'auto' });
      assert.equal(out.purged.length, 0, '根外目录不删');
      assert.ok(existsSync(outside), '目录仍在');
      assert.equal(recOf('nx-kv-rm1'), undefined);

      const inside = writePlugin(join(s.appDir, 'plugins', 'repos'), {
        name: 'nx-kv-rm2',
        id: 'rm2-ext',
      });
      external.upsertExternalRecord({
        package: 'nx-kv-rm2',
        dir: inside,
        source: 'git:https://example.com/nx-kv-rm2.git',
        addedAt: new Date().toISOString(),
      });
      out = await install.removeExternalPlugin('nx-kv-rm2', { purge: 'auto' });
      assert.deepEqual(out.purged, [inside]);
      assert.equal(existsSync(inside), false, '安装根内的目录被删');
      registry.resetPluginCache();
    });
  } finally {
    const npm = await import('../../src/modules/plugin/npm.ts');
    npm.setNpmProbeForTest(null);
    npm.clearNpmCache();
    const registry = await import('../../src/modules/plugin/registry.ts');
    registry.resetPluginCache();
    s.reset();
  }
});
