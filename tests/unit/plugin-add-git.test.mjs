// plugin add 的 git 通道（#373）：失败诊断、复用目录守护、非插件克隆清理。
//
// 全部离线：远端用临时目录里的本地裸仓库（git+file:// 克隆，真跑 git，不触网）。
// 安装根（$NX_KV_HOME/plugins/repos）是 import 时定下的模块常量，全文件共用一个 store。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createTestStore } from '../support/test-store.mjs';

const GIT_BASE = ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'init.defaultBranch=main'];
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...GIT_BASE, ...args], { encoding: 'utf8' }).trim();
const gitAvailable = spawnSync('git', ['--version']).status === 0;

function writePluginAt(dir, name = 'nx-kv-gitadd') {
  mkdirSync(join(dir, 'dist', 'server'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      { name, version: '0.0.1', type: 'module', nxkv: { api: '^1', server: 'dist/server/index.js' } },
      null,
      2,
    ),
    'utf8',
  );
  writeFileSync(
    join(dir, 'dist', 'server', 'index.js'),
    `export default { id: 'gitadd-ext', version: '0.0.1', api: '^1', name: 'GitAdd', order: 50, ` +
      `defaultEnabled: true, entries() { return []; }, buildDraft() { throw new Error('no'); } };\n`,
    'utf8',
  );
}

/** 本地裸远端：content = 'plugin' 推一份完整插件包；'empty' 不推任何提交；'plain' 只推 README。 */
function makeBare(root, name, content) {
  const bare = join(root, `${name}.git`);
  mkdirSync(bare, { recursive: true });
  git(root, 'init', '--bare', bare);
  if (content === 'empty') return { bare, url: `git+${pathToFileURL(bare).href}` };
  const work = join(root, `${name}-work`);
  if (content === 'plugin') writePluginAt(work);
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, 'README.md'), 'demo\n', 'utf8');
  git(work, 'init');
  git(work, 'add', '-A');
  git(work, 'commit', '-m', 'init');
  git(work, 'push', bare, 'HEAD');
  return { bare, url: `git+${pathToFileURL(bare).href}` };
}

test('plugin add git：失败诊断 / 目录守护 / 非插件清理', async (t) => {
  const s = await createTestStore();
  const repos = join(s.appDir, 'plugins', 'repos');
  try {
    const install = await import('../../src/modules/plugin/install.ts');
    const external = await import('../../src/modules/plugin/external.ts');
    if (!gitAvailable) return t.skip('本机没有 git');

    await t.test('克隆失败给诊断（远端不存在），目录无残留', async () => {
      const missing = join(s.dir, 'no-such-repo.git');
      await assert.rejects(
        () => install.addExternalPlugin(`git+${pathToFileURL(missing).href}`, { noBuild: true }),
        (e) => {
          const msg = String(e.message);
          assert.match(msg, /克隆插件仓库失败/);
          assert.match(msg, /远端仓库不存在或不可访问/);
          return true;
        },
      );
      assert.equal(existsSync(join(repos, 'no-such-repo')), false, '失败克隆不留残留目录');
    });

    await t.test('空仓库：清理克隆，报「远端仓库是空的」', async () => {
      const { url } = makeBare(join(s.dir, 'r1'), 'empty-373', 'empty');
      await assert.rejects(
        () => install.addExternalPlugin(url, { noBuild: true }),
        /远端仓库是空的/,
      );
      assert.equal(existsSync(join(repos, 'empty-373')), false, '空仓克隆已清理');
    });

    await t.test('非插件仓（根上没有插件清单）：清理并报不是插件包', async () => {
      const { url } = makeBare(join(s.dir, 'r2'), 'plain-373', 'plain');
      await assert.rejects(
        () => install.addExternalPlugin(url, { noBuild: true }),
        /仓库根不是 nx-kv 插件包/,
      );
      assert.equal(existsSync(join(repos, 'plain-373')), false, '非插件克隆已清理');
    });

    await t.test('目录已存在但不是 git 克隆：拒绝并指路', async () => {
      const stale = join(repos, 'stale-373');
      mkdirSync(stale, { recursive: true });
      writeFileSync(join(stale, 'keep.txt'), 'x', 'utf8');
      await assert.rejects(
        () => install.addExternalPlugin(`git+${pathToFileURL(join(s.dir, 'r3', 'stale-373.git')).href}`, { noBuild: true }),
        (e) => {
          const msg = String(e.message);
          assert.match(msg, /不是可更新的 git 克隆/);
          assert.match(msg, /删除该目录/);
          return true;
        },
      );
      assert.ok(existsSync(join(stale, 'keep.txt')), '不是本次克隆的目录不删');
    });

    await t.test('目录已存在但 origin 是另一个仓库：拒绝 pull', async () => {
      const a = makeBare(join(s.dir, 'r4a'), 'a-373', 'plugin');
      const b = makeBare(join(s.dir, 'r4b'), 'b-373', 'plugin');
      mkdirSync(repos, { recursive: true });
      // 目录名 = b 的仓库名，但里面克隆的是 a
      git(repos, 'clone', '--depth', '1', pathToFileURL(a.bare).href, 'b-373');
      await assert.rejects(
        () => install.addExternalPlugin(b.url, { noBuild: true }),
        (e) => {
          const msg = String(e.message);
          assert.match(msg, /另一个仓库的克隆/);
          assert.match(msg, /origin = /);
          return true;
        },
      );
    });

    await t.test('正常克隆 → 重复 add 复用同 origin 目录走 pull', async () => {
      const { url } = makeBare(join(s.dir, 'r5'), 'ok-373', 'plugin');
      const first = await install.addExternalPlugin(url, { noBuild: true });
      assert.equal(first.package, 'nx-kv-gitadd');
      assert.equal(first.error, '');
      assert.match(first.source, /^git:file:/);

      const second = await install.addExternalPlugin(url, { noBuild: true });
      assert.equal(second.dir, first.dir, '同 origin 复用目录');
      assert.equal(second.error, '');
      assert.equal(external.readExternalRecords().filter((r) => r.package === 'nx-kv-gitadd').length, 1, '登记仍是一条');
    });
  } finally {
    const origin = await import('../../src/modules/plugin/origin.ts');
    origin.clearGitCache();
    const registry = await import('../../src/modules/plugin/registry.ts');
    registry.resetPluginCache();
    s.reset();
  }
});
