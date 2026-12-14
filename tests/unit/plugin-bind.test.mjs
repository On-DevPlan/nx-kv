// plugin bind（#372）：来源不明插件绑定到 package.json 声明的 git 仓库。
//
// 全部离线：git 远端用临时目录里的本地裸仓库（git+file:/// 克隆，真跑 git，不触网）。
//
// 全文件共用一个临时 store：core/paths.ts 的 APP_DIR 是 import 时定下的模块常量，
// 同一进程里换第二个 store 会让「安装根」指向已删除的旧目录。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createTestStore } from '../support/test-store.mjs';

function writePluginAt(dir, { name = 'nx-kv-bind', id = 'bind-ext', repository } = {}) {
  mkdirSync(join(dir, 'dist', 'server'), { recursive: true });
  const pkg = {
    name,
    version: '0.0.1',
    type: 'module',
    nxkv: { api: '^1', server: 'dist/server/index.js' },
    ...(repository ? { repository: { type: 'git', url: repository } } : {}),
  };
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2), 'utf8');
  writeFileSync(
    join(dir, 'dist', 'server', 'index.js'),
    `export default { id: ${JSON.stringify(id)}, version: '0.0.1', api: '^1', name: 'Bind', order: 50, ` +
      `defaultEnabled: true, entries() { return []; }, buildDraft() { throw new Error('no'); } };\n`,
    'utf8',
  );
  return dir;
}

const GIT_BASE = ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'init.defaultBranch=main'];
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...GIT_BASE, ...args], { encoding: 'utf8' }).trim();
const gitAvailable = spawnSync('git', ['--version']).status === 0;

/** 临时目录里的「远端裸仓库」：插件包（含 dist 产物）就在仓库根，克隆后免构建即可加载。 */
function makeRemote(root, name = 'remote-bind') {
  const bare = join(root, `${name}.git`);
  const work = join(root, name);
  mkdirSync(bare, { recursive: true });
  git(root, 'init', '--bare', bare);
  writePluginAt(work, { name: 'nx-kv-bind', id: 'bind-ext' });
  writeFileSync(join(work, 'README.md'), 'demo\n', 'utf8');
  git(work, 'init');
  git(work, 'add', '-A');
  git(work, 'commit', '-m', 'init');
  git(work, 'remote', 'add', 'origin', bare);
  git(work, 'push', '-u', 'origin', 'main');
  return {
    bare,
    url: `git+${pathToFileURL(bare).href}`,
    /** 推一个不含 package.json 的新提交：HEAD 前进但不触发重装依赖。 */
    pushCommit(note) {
      writeFileSync(join(work, 'NOTES.md'), `${note}\n`, 'utf8');
      git(work, 'add', '-A');
      git(work, 'commit', '-m', note);
      git(work, 'push', 'origin', 'main');
      return git(work, 'rev-parse', 'HEAD');
    },
  };
}

const samePath = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

test('plugin bind：来源不明插件绑到声明的 git 仓库', async (t) => {
  const s = await createTestStore();
  try {
    const install = await import('../../src/modules/plugin/install.ts');
    const bind = await import('../../src/modules/plugin/bind.ts');
    const external = await import('../../src/modules/plugin/external.ts');
    const registry = await import('../../src/modules/plugin/registry.ts');
    const npm = await import('../../src/modules/plugin/npm.ts');
    const origin = await import('../../src/modules/plugin/origin.ts');
    const host = await import('../../src/modules/plugin/host.ts');
    const rowOf = async (id) => (await host.listPlugins()).find((p) => p.id === id);
    const records = () => external.readExternalRecords();

    await t.test('判定：gitBindUrlOf 登记的 git 来源优先，其次 package.json 声明', () => {
      const dir = writePluginAt(join(s.dir, 'pf'), { name: 'nx-kv-pf', repository: 'git+https://github.com/o/nx-kv-pf.git' });
      assert.equal(origin.gitBindUrlOf(dir, `dir:${dir}`), 'git+https://github.com/o/nx-kv-pf.git', '声明原样返回（保留 git+ 前缀）');
      assert.equal(origin.gitBindUrlOf(dir, 'npm:nx-kv-pf'), 'git+https://github.com/o/nx-kv-pf.git');
      assert.equal(origin.gitBindUrlOf(dir, 'git:https://github.com/o/other.git'), 'https://github.com/o/other.git');
      const plain = writePluginAt(join(s.dir, 'plain'), { name: 'nx-kv-plain' });
      assert.equal(origin.gitBindUrlOf(plain, `dir:${plain}`), '', '没声明 repository 就没有可绑定的地址');
    });

    await t.test('拒绝：已有来源 / 没有地址 / 目标不存在', async () => {
      await assert.rejects(() => bind.bindExternalPluginSource(''), /用法/);
      await assert.rejects(() => bind.bindExternalPluginSource('不存在的插件'), /没有登记为/);

      // npm 通道：已有明确来源，拒绝
      const npmDir = writePluginAt(join(s.appDir, 'plugins', 'node_modules', 'nx-kv-npmch'), { name: 'nx-kv-npmch', id: 'npmch-ext' });
      external.upsertExternalRecord({ package: 'nx-kv-npmch', dir: npmDir, source: 'npm:nx-kv-npmch', addedAt: new Date().toISOString() });
      registry.resetPluginCache();
      await assert.rejects(() => bind.bindExternalPluginSource('npmch-ext'), /已有明确的更新来源/);

      // dir 来源但没声明 repository：没有可绑定的地址
      const noRepo = writePluginAt(join(s.dir, 'no-repo'), { name: 'nx-kv-norepo', id: 'norepo-ext' });
      external.upsertExternalRecord({ package: 'nx-kv-norepo', dir: noRepo, source: `dir:${noRepo}`, addedAt: new Date().toISOString() });
      registry.resetPluginCache();
      await assert.rejects(() => bind.bindExternalPluginSource('norepo-ext'), /没有可绑定的 git 地址/);

      // 声明的「仓库」不是 git 地址（npm 简写）
      const shorthand = writePluginAt(join(s.dir, 'shorthand'), { name: 'nx-kv-sh', id: 'sh-ext', repository: 'On-DevPlan/nx-kv-sh' });
      external.upsertExternalRecord({ package: 'nx-kv-sh', dir: shorthand, source: `dir:${shorthand}`, addedAt: new Date().toISOString() });
      registry.resetPluginCache();
      await assert.rejects(() => bind.bindExternalPluginSource('sh-ext'), /无法识别来源|不是可克隆的 git 地址/);
    });

    await t.test('绑定：克隆到安装根 repos/、换登记、之后跟随 git 更新', async (tt) => {
      if (!gitAvailable) return tt.skip('本机没有 git');
      const remote = makeRemote(join(s.dir, 'remote'));
      const localDir = writePluginAt(join(s.dir, 'pf-src'), { name: 'nx-kv-bind', id: 'bind-ext', repository: remote.url });
      external.upsertExternalRecord({ package: 'nx-kv-bind', dir: localDir, source: `dir:${localDir}`, addedAt: new Date().toISOString() });
      registry.resetPluginCache();

      let row = await rowOf('bind-ext');
      assert.equal(row.channel, 'unknown');
      assert.equal(row.canBind, true, '来源不明且有声明仓库 → 面板可绑定');
      assert.equal(row.bindUrl, remote.url);
      assert.equal(row.canUpdate, false);

      const done = await bind.bindExternalPluginSource('bind-ext');
      assert.equal(done.package, 'nx-kv-bind');
      assert.equal(done.url, remote.url);
      assert.equal(done.from, localDir);
      assert.equal(done.restartRequired, true);
      const cloneDir = join(s.appDir, 'plugins', 'repos', 'remote-bind');
      assert.equal(done.dir, cloneDir);
      assert.ok(existsSync(join(cloneDir, 'dist', 'server', 'index.js')), '克隆里有产物');

      // 登记：旧目录注销（文件保留），新目录登记为 git 来源
      assert.equal(records().some((r) => samePath(r.dir, localDir)), false, '旧登记已注销');
      assert.ok(existsSync(localDir), '本地目录文件保留');
      const rec = records().find((r) => samePath(r.dir, cloneDir));
      assert.ok(rec, '新登记存在');
      assert.match(rec.source, /^git:file:/);

      registry.resetPluginCache();
      row = await rowOf('bind-ext');
      assert.equal(row.channel, 'git', '绑定后跟随 git 更新');
      assert.equal(row.canBind, false);
      assert.match(row.gitUrl, /^file:/);

      // 绑定后真的能跟随远端：推一个新提交 → 检查 → 更新
      const next = remote.pushCommit('v2');
      await npm.checkExternalPlugins({ force: true });
      row = await rowOf('bind-ext');
      assert.equal(row.remoteState, 'outdated');
      assert.equal(row.canUpdate, true);
      const upd = await install.updateExternalPlugin('bind-ext');
      assert.equal(upd.channel, 'git');
      assert.notEqual(upd.from, upd.to, '确实拉到了新提交');
      assert.equal(upd.to, next.slice(0, 7));
    });

    await t.test('绑定后再绑拒绝：git 通道已有明确来源', async () => {
      await assert.rejects(() => bind.bindExternalPluginSource('bind-ext'), /已有明确的更新来源/);
    });
  } finally {
    const npm = await import('../../src/modules/plugin/npm.ts');
    npm.clearNpmCache();
    const origin = await import('../../src/modules/plugin/origin.ts');
    origin.clearGitCache();
    const registry = await import('../../src/modules/plugin/registry.ts');
    registry.resetPluginCache();
    s.reset();
  }
});
