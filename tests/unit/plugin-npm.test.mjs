// 外部插件的更新通道（#370）：npm / git / 来源不明——判定、远端比对、更新与卸载边界。
//
// 全部离线：npm 探测走注入桩；git 通道用临时目录里的本地裸仓库当远端（真跑 git，不触网）。
//
// 全文件共用一个临时 store：core/paths.ts 的 APP_DIR 是 import 时定下的模块常量，
// 同一进程里换第二个 store 会让「安装根」指向已删除的旧目录。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';

function writePluginAt(dir, { name = 'nx-kv-demo', id = 'demo-ext', version = '0.0.1', repository, build = false } = {}) {
  mkdirSync(join(dir, 'dist', 'server'), { recursive: true });
  const pkg = {
    name,
    version,
    type: 'module',
    nxkv: { api: '^1', server: 'dist/server/index.js' },
    ...(repository ? { repository: { type: 'git', url: repository } } : {}),
    ...(build ? { scripts: { build: 'node build.mjs' } } : {}),
  };
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2), 'utf8');
  writeFileSync(
    join(dir, 'dist', 'server', 'index.js'),
    `export default { id: ${JSON.stringify(id)}, version: ${JSON.stringify(version)}, api: '^1', name: 'Demo', order: 50, ` +
      `defaultEnabled: true, entries() { return []; }, buildDraft() { throw new Error('no'); } };\n`,
    'utf8',
  );
  return dir;
}

function writePlugin(root, opts = {}) {
  return writePluginAt(join(root, opts.name || 'nx-kv-demo'), opts);
}

const hit = (version) => async (pkg) => ({ package: pkg, version, error: '', notFound: false });
const miss = (notFound = true) => async (pkg) => ({
  package: pkg,
  version: '',
  error: notFound ? `npm 上没有包「${pkg}」` : '网络超时',
  notFound,
});

const GIT_BASE = ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'init.defaultBranch=main'];
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...GIT_BASE, ...args], { encoding: 'utf8' }).trim();
const gitAvailable = spawnSync('git', ['--version']).status === 0;

/** 临时目录里的「远端裸仓库 + 克隆」：插件包就在仓库根（与 plugin add 的 git 安装布局一致）。 */
function makeRemote(root, { build = false } = {}) {
  const bare = join(root, 'remote.git');
  const work = join(root, 'work');
  mkdirSync(bare, { recursive: true });
  git(root, 'init', '--bare', bare);
  writePluginAt(work, { name: 'nx-kv-git', id: 'git-ext', build });
  writeFileSync(join(work, 'README.md'), 'demo\n', 'utf8');
  if (build) {
    // 产物不进仓库：拉完必须重建。版本放 version.txt，改版本不碰 package.json（不触发装依赖）。
    writeFileSync(join(work, '.gitignore'), 'dist/\n', 'utf8');
    writeFileSync(join(work, 'version.txt'), '0.0.1\n', 'utf8');
    writeFileSync(
      join(work, 'build.mjs'),
      `import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';\n` +
        `const v = readFileSync('version.txt', 'utf8').trim();\n` +
        `mkdirSync('dist/server', { recursive: true });\n` +
        `writeFileSync('dist/server/index.js', \`export default { id: 'git-ext', version: '\${v}', api: '^1', name: 'Git', order: 50, defaultEnabled: true, entries() { return []; }, buildDraft() { throw new Error('no'); } };\\n\`);\n`,
      'utf8',
    );
    mkdirSync(join(work, 'node_modules'), { recursive: true }); // 让 ensureBuilt 不去跑 npm install
  }
  git(work, 'init');
  git(work, 'add', '-A');
  git(work, 'commit', '-m', 'init');
  git(work, 'remote', 'add', 'origin', bare);
  git(work, 'push', '-u', 'origin', 'main');
  const clone = join(root, 'clone');
  git(root, 'clone', bare, clone);
  if (build) execFileSync(process.execPath, ['build.mjs'], { cwd: clone, encoding: 'utf8' }); // 克隆后先构建一次才有产物可加载
  return {
    bare,
    clone,
    pushToRemote(version) {
      const file = build ? join(work, 'version.txt') : join(work, 'package.json');
      if (build) {
        writeFileSync(file, `${version}\n`, 'utf8');
      } else {
        const pkg = JSON.parse(readFileSync(file, 'utf8'));
        pkg.version = version;
        writeFileSync(file, JSON.stringify(pkg, null, 2), 'utf8');
      }
      git(work, 'add', '-A');
      git(work, 'commit', '-m', `v${version}`);
      git(work, 'push', 'origin', 'main');
      return git(work, 'rev-parse', 'HEAD');
    },
  };
}

test('外部插件更新通道：npm / git / 来源不明', async (t) => {
  const s = await createTestStore();
  try {
    const install = await import('../../src/modules/plugin/install.ts');
    const external = await import('../../src/modules/plugin/external.ts');
    const registry = await import('../../src/modules/plugin/registry.ts');
    const npm = await import('../../src/modules/plugin/npm.ts');
    const origin = await import('../../src/modules/plugin/origin.ts');
    const host = await import('../../src/modules/plugin/host.ts');
    const rowOf = async (id) => (await host.listPlugins()).find((p) => p.id === id);
    const recOf = (name) => external.readExternalRecords().find((r) => r.package === name);

    await t.test('纯判定：来源前缀 / 版本对齐 / 非法包名 / 通道', async () => {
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

      const plain = writePlugin(s.dir, { name: 'nx-kv-plain', id: 'plain-ext', repository: 'git+https://github.com/o/nx-kv-plain.git' });
      const unknown = origin.originOf(plain, `dir:${plain}`, 'nx-kv-plain');
      assert.equal(unknown.channel, 'unknown');
      assert.match(unknown.hint, /nx-kv plugin add https:\/\/github\.com\/o\/nx-kv-plain\.git/);
      assert.equal(origin.originOf(plain, 'npm:nx-kv-plain@1.0.0', 'nx-kv-plain').ref, 'nx-kv-plain');
      const installed = join(s.appDir, 'plugins', 'node_modules', 'nx-kv-inst');
      mkdirSync(installed, { recursive: true });
      writeFileSync(join(installed, 'package.json'), JSON.stringify({ name: 'nx-kv-inst', version: '0.0.1' }), 'utf8');
      const underNm = origin.originOf(installed, `home:${installed}`, 'nx-kv-inst');
      assert.equal(underNm.channel, 'npm');
      assert.equal(underNm.ref, 'nx-kv-inst');
    });

    await t.test('来源不明：目录来源只读探测 npm、不登记；update 拒绝并给下一步', async () => {
      await install.addExternalPlugin(writePlugin(s.dir), { noBuild: true });
      let row = await rowOf('demo-ext');
      assert.equal(row.external, true);
      assert.equal(row.channel, 'unknown');
      assert.equal(row.sourceKind, 'dir');
      assert.equal(row.npmPackage, '');
      assert.equal(row.remoteState, 'unknown');
      assert.equal(row.canRemove, true);
      assert.equal(row.canUpdate, false);
      assert.match(row.originHint, /点「检查更新」/);

      // npm 上有同名包：只把「下一步」说具体，不登记、不改通道。
      npm.setNpmProbeForTest(hit('0.0.2'));
      const rows = await npm.checkExternalPlugins({ force: true });
      assert.equal(rows.length, 1);
      assert.equal(rows[0].channel, 'unknown');
      assert.equal(rows[0].registered, false);
      assert.equal(recOf('nx-kv-demo').npm, undefined, '来源不明的插件不登记 npm 来源');
      row = await rowOf('demo-ext');
      assert.equal(row.channel, 'unknown');
      assert.equal(row.canUpdate, false);
      assert.match(row.originHint, /npm 上有 nx-kv-demo v0\.0\.2.*nx-kv plugin add nx-kv-demo/);

      await assert.rejects(() => install.updateExternalPlugin('nx-kv-demo'), /来源不明，无法自动更新/);
      await assert.rejects(() => install.updateExternalPlugin('不存在的插件'), /没有登记为/);
    });

    await t.test('npm 通道：登记 → 对齐 → 落后可更新 → 404 注销 → 网络失败保留', async () => {
      const dir = writePlugin(join(s.appDir, 'plugins', 'node_modules'), { name: 'nx-kv-npm', id: 'npm-ext' });
      external.upsertExternalRecord({
        package: 'nx-kv-npm',
        dir,
        source: 'npm:nx-kv-npm',
        addedAt: new Date().toISOString(),
      });
      registry.resetPluginCache();
      let row = await rowOf('npm-ext');
      assert.equal(row.channel, 'npm');
      assert.equal(row.npmPackage, 'nx-kv-npm');
      assert.equal(row.remoteState, 'unknown', '未检查时远端未知');
      assert.equal(row.canUpdate, false);

      npm.setNpmProbeForTest(hit('0.0.2'));
      let rows = await npm.checkExternalPlugins({ force: true });
      const mine = rows.find((r) => r.id === 'npm-ext');
      assert.equal(mine.registered, true);
      assert.equal(recOf('nx-kv-npm').npm.version, '0.0.2');
      row = await rowOf('npm-ext');
      assert.equal(row.remoteVersion, '0.0.2');
      assert.equal(row.remoteState, 'outdated');
      assert.equal(row.canUpdate, true);
      assert.equal(row.canRemove, true);

      npm.setNpmProbeForTest(hit('0.0.1'));
      await npm.checkExternalPlugins({ force: true });
      assert.equal((await rowOf('npm-ext')).remoteState, 'aligned');

      npm.setNpmProbeForTest(miss(true));
      await npm.checkExternalPlugins({ force: true });
      assert.equal(recOf('nx-kv-npm').npm, undefined);
      row = await rowOf('npm-ext');
      assert.equal(row.remoteState, 'unknown');
      assert.equal(row.canUpdate, false);

      npm.setNpmProbeForTest(hit('0.0.2'));
      await npm.checkExternalPlugins({ force: true });
      npm.setNpmProbeForTest(miss(false));
      rows = await npm.checkExternalPlugins({ force: true });
      assert.equal(rows.find((r) => r.id === 'npm-ext').npm.version, '0.0.2');
      assert.match(rows.find((r) => r.id === 'npm-ext').error, /网络超时/);
    });

    await t.test('npm 通道：安装根 node_modules 下未登记的包同样跟随 npm', async () => {
      writePlugin(join(s.appDir, 'plugins', 'node_modules'), { name: 'nx-kv-loose', id: 'loose-ext' });
      registry.resetPluginCache();
      npm.setNpmProbeForTest(hit('0.0.5'));
      const rows = await npm.checkExternalPlugins({ force: true });
      assert.equal(rows.find((r) => r.id === 'loose-ext').registered, false);
      const row = await rowOf('loose-ext');
      assert.equal(row.channel, 'npm');
      assert.equal(row.npmPackage, 'nx-kv-loose');
      assert.equal(row.remoteState, 'outdated');
      assert.equal(row.canUpdate, true, '没登记也能更新（包名取插件自己的清单）');
      assert.equal(row.canRemove, false);
    });

    await t.test('git 通道：远端比对 → 落后可更新 → pull --ff-only；脏工作区拒绝', async (tt) => {
      if (!gitAvailable) return tt.skip('本机没有 git');
      const remote = makeRemote(join(s.dir, 'git-plain'));
      external.upsertExternalRecord({
        package: 'nx-kv-git',
        dir: remote.clone,
        source: `git:${remote.bare}`,
        addedAt: new Date().toISOString(),
      });
      registry.resetPluginCache();
      let row = await rowOf('git-ext');
      assert.equal(row.channel, 'git');
      assert.equal(row.gitBranch, 'main');
      assert.equal(row.remoteState, 'unknown', '没比对过远端时不谎报');
      assert.equal(row.canUpdate, false);

      let rows = await npm.checkExternalPlugins({ force: true });
      let mine = rows.find((r) => r.id === 'git-ext');
      assert.equal(mine.channel, 'git');
      assert.equal(mine.error, '');
      assert.equal(mine.git.remoteHead, mine.git.head);
      row = await rowOf('git-ext');
      assert.equal(row.remoteState, 'aligned');
      assert.equal(row.canUpdate, false);

      const next = remote.pushToRemote('0.0.2');
      rows = await npm.checkExternalPlugins({ force: true });
      mine = rows.find((r) => r.id === 'git-ext');
      assert.equal(mine.git.remoteHead, next);
      row = await rowOf('git-ext');
      assert.equal(row.remoteState, 'outdated');
      assert.equal(row.canUpdate, true);
      assert.equal(row.remoteRev, next.slice(0, 7));
      assert.notEqual(row.localRev, row.remoteRev);

      // 脏工作区：拒绝，不动目录。
      writeFileSync(join(remote.clone, 'README.md'), 'local edit\n', 'utf8');
      await assert.rejects(() => install.updateExternalPlugin('git-ext'), /未提交的改动/);
      assert.equal(git(remote.clone, 'rev-parse', 'HEAD'), mine.git.head, '拒绝时没有拉取');
      git(remote.clone, 'checkout', '--', 'README.md');

      const done = await install.updateExternalPlugin('git-ext');
      assert.equal(done.channel, 'git');
      assert.equal(done.to, next.slice(0, 7));
      assert.notEqual(done.from, done.to);
      assert.equal(done.restartRequired, true);
      row = await rowOf('git-ext');
      assert.equal(row.version, '0.0.2', '清单版本已跟上（产物要重启 serve 才重新 import）');
      assert.equal(row.remoteState, 'aligned', '更新后回填远端状态，不再显示未检查');
      assert.equal(row.canUpdate, false);
    });

    await t.test('git 通道：产物没被 git 跟踪时拉完要重建', async (tt) => {
      if (!gitAvailable) return tt.skip('本机没有 git');
      const remote = makeRemote(join(s.dir, 'git-build'), { build: true });
      external.upsertExternalRecord({
        package: 'nx-kv-git',
        dir: remote.clone,
        source: `git:${remote.bare}`,
        addedAt: new Date().toISOString(),
      });
      registry.resetPluginCache();
      remote.pushToRemote('0.0.3');
      await npm.checkExternalPlugins({ force: true });
      assert.equal((await rowOf('git-ext')).canUpdate, true);

      const done = await install.updateExternalPlugin('git-ext');
      assert.equal(done.channel, 'git');
      const built = readFileSync(join(remote.clone, 'dist', 'server', 'index.js'), 'utf8');
      assert.match(built, /version: '0\.0\.3'/, '产物按拉到的源码重建');
      assert.match(built, /id: 'git-ext'/);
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

      const inside = writePlugin(join(s.appDir, 'plugins', 'repos'), { name: 'nx-kv-rm2', id: 'rm2-ext' });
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
    const origin = await import('../../src/modules/plugin/origin.ts');
    origin.clearGitCache();
    const registry = await import('../../src/modules/plugin/registry.ts');
    registry.resetPluginCache();
    s.reset();
  }
});
