// plugin dev：独立开发宿主的契约检查与最小 HTTP 面。
// 用临时插件目录，不碰真实插件与 ~/.nx-kv；端口用 0 让系统分配。
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkPluginDir } from '../../src/modules/plugin/dev/check.ts';
import { readDevManifest } from '../../src/modules/plugin/dev/manifest.ts';
import { startPluginDev } from '../../src/modules/plugin/dev/server.ts';

const root = mkdtempSync(join(tmpdir(), 'nxkv-plugin-dev-test-'));
const pluginDir = join(root, 'demo-plugin');
const home = join(root, 'home');

function write(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

before(() => {
  write(
    join(pluginDir, 'package.json'),
    JSON.stringify({
      name: 'nxkv-demo-plugin',
      version: '0.0.1',
      type: 'module',
      nxkv: {
        api: '^1',
        server: 'dist/server/index.js',
        client: 'dist/client/client.js',
        style: 'dist/client/style.css',
      },
    }),
  );
  write(
    join(pluginDir, 'dist/server/index.js'),
    `export default {
  id: 'demo',
  version: '0.0.1',
  api: '^1',
  name: 'Demo',
  icon: 'star',
  order: 1,
  defaultEnabled: true,
  storageVersion: 1,
  migrateStorage(db) {
    db.exec('CREATE TABLE IF NOT EXISTS dev_demo (x INTEGER)');
    return 1;
  },
  entries() { return []; },
  async buildDraft() { return { body: 'demo' }; },
  gettask() { return []; },
  candidates() { return [{ id: 'demo:a', label: 'A' }]; },
  rpc: {
    async echo(ctx, params) { return { params, db: ctx.storage.path }; },
    async boom() { throw new Error('boom'); },
  },
};`,
  );
  write(join(pluginDir, 'dist/client/client.js'), '/* demo client */');
  write(join(pluginDir, 'dist/client/style.css'), '.demo{color:#222}');
});

after(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('plugin dev', () => {
  test('readDevManifest：解析并收口 nxkv 清单', () => {
    const manifest = readDevManifest(pluginDir);
    assert.equal(manifest.api, '^1');
    assert.equal(manifest.server, join(pluginDir, 'dist', 'server', 'index.js'));
    assert.equal(manifest.client, join(pluginDir, 'dist', 'client', 'client.js'));
  });

  test('checkPluginDir：清单 / 产物 / 加载 / 生命周期 / RPC', async () => {
    const report = await checkPluginDir(pluginDir);
    assert.equal(report.ok, true, report.lines.join('\n'));
    assert.equal(report.pluginId, 'demo');
    assert.ok(report.lines.some((line) => line.includes('migrateStorage -> v1')));
    assert.ok(report.lines.some((line) => line.includes('candidates 1 个')));
    assert.ok(report.lines.some((line) => line.includes('echo')));
  });

  test('checkPluginDir：目录不是插件时给出失败而不是抛栈', async () => {
    const report = await checkPluginDir(join(root, 'missing'));
    assert.equal(report.ok, false);
    assert.ok(report.lines.some((line) => line.includes('package.json')));
  });

  test('HTTP：/api/plugins、/api/plugins/rpc、插件静态资源', async () => {
    const handle = await startPluginDev({ dir: pluginDir, port: 0, open: false, home });
    try {
      const base = handle.url.replace(/\/$/, '');

      const list = await (await fetch(`${base}/api/plugins`)).json();
      assert.equal(list.ok, true);
      assert.equal(list.data[0].id, 'demo');
      assert.equal(list.data[0].clientUrl, '/plugins/demo/client.js');

      const rpc = await (
        await fetch(`${base}/api/plugins/rpc`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pluginId: 'demo', method: 'echo', params: { n: 1 } }),
        })
      ).json();
      assert.equal(rpc.ok, true);
      assert.deepEqual(rpc.data.params, { n: 1 });
      assert.ok(String(rpc.data.db).startsWith(home));

      const failed = await fetch(`${base}/api/plugins/rpc`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pluginId: 'demo', method: 'boom' }),
      });
      assert.equal(failed.status, 500);
      const failedBody = await failed.json();
      assert.match(failedBody.error, /boom/);

      const missing = await fetch(`${base}/api/plugins/rpc`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pluginId: 'demo', method: 'nope' }),
      });
      assert.equal(missing.status, 404);

      assert.equal((await fetch(`${base}/plugins/demo/client.js`)).status, 200);
      assert.equal((await fetch(`${base}/plugins/demo/style.css`)).status, 200);
      assert.equal((await fetch(`${base}/plugins/other/client.js`)).status, 404);
    } finally {
      await handle.close();
    }
  });
});
