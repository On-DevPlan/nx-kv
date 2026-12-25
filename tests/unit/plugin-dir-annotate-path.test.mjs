// 目录要求表单的「路径不存在 → 创建目录 / 文件」：相对路径落仓库根、绝对路径按原值。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';

const REPO = 'local/dir-path-demo';

test('dir-annotate pathInfo / pathCreate：相对多级、绝对路径、不覆盖、拒绝越界', async () => {
  const s = await createTestStore();
  try {
    const repos = await import('../../src/modules/repos/service.js');
    await repos.addRepo({ path: s.appDir, key: REPO, name: 'dir-path-demo', type: 'dev' });
    const host = await import('../../src/modules/plugin/host.ts');

    // 不存在 → pathInfo 说没有；创建目录（a/b/c 多级）落到仓库根。
    const before = await host.callRpc('dir-annotate', 'pathInfo', { repoKey: REPO, path: 'docs/api' }, { repoKey: REPO });
    assert.equal(before.exists, false);
    const dir = await host.callRpc('dir-annotate', 'pathCreate', {
      repoKey: REPO,
      path: 'docs/api',
      kind: 'dir',
    }, { repoKey: REPO });
    assert.equal(dir.path, 'docs/api');
    assert.equal(dir.type, 'dir');
    assert.ok(existsSync(join(s.appDir, 'docs', 'api')), '多级目录按 / 语法创建');
    const withSlash = await host.callRpc('dir-annotate', 'pathInfo', { repoKey: REPO, path: 'docs/api/' }, { repoKey: REPO });
    assert.equal(withSlash.exists, true, '尾部斜杠不影响存在性判断');

    // 文件：父目录不存在时一起补齐；空文件落盘。
    const file = await host.callRpc('dir-annotate', 'pathCreate', {
      repoKey: REPO,
      path: 'src/deep/note.md',
      kind: 'file',
    }, { repoKey: REPO });
    assert.equal(file.path, 'src/deep/note.md');
    assert.equal(file.type, 'file');
    assert.ok(existsSync(join(s.appDir, 'src', 'deep', 'note.md')));
    const after = await host.callRpc('dir-annotate', 'pathInfo', { repoKey: REPO, path: 'src/deep/note.md' }, { repoKey: REPO });
    assert.equal(after.exists, true);
    assert.equal(after.type, 'file');

    // 已存在不覆盖：目录 / 文件都拒绝。
    await assert.rejects(
      () => host.callRpc('dir-annotate', 'pathCreate', { repoKey: REPO, path: 'docs/api', kind: 'dir' }, { repoKey: REPO }),
      /目标已存在（目录）/,
    );
    await assert.rejects(
      () => host.callRpc('dir-annotate', 'pathCreate', { repoKey: REPO, path: 'src/deep/note.md', kind: 'file' }, { repoKey: REPO }),
      /目标已存在（文件）/,
    );

    // 绝对路径：D:/… 风格按原值创建（测试用临时目录的绝对路径）。
    const absDir = join(s.dir, 'outside', 'sub');
    const abs = await host.callRpc('dir-annotate', 'pathCreate', {
      repoKey: REPO,
      path: absDir,
      kind: 'dir',
    }, { repoKey: REPO });
    assert.equal(abs.isAbsolute, true);
    assert.ok(existsSync(absDir), '绝对路径目录创建');
    const absFile = join(s.dir, 'outside', 'sub', 'a.txt');
    await host.callRpc('dir-annotate', 'pathCreate', { repoKey: REPO, path: absFile, kind: 'file' }, { repoKey: REPO });
    assert.ok(existsSync(absFile), '绝对路径文件创建');

    // 相对路径的 .. 拒绝（不能借表单逃出仓库根）。
    await assert.rejects(
      () => host.callRpc('dir-annotate', 'pathCreate', { repoKey: REPO, path: '../escape', kind: 'dir' }, { repoKey: REPO }),
      /非法路径/,
    );
    assert.equal(existsSync(join(s.appDir, '..', 'escape')), false);

    // 组主题切仓库：ctx 的根对不上时，客户端从 /api/plugins/context 拿到的 repoRoot 兜底。
    const otherRoot = join(s.dir, 'group-member');
    mkdirSync(otherRoot, { recursive: true });
    const byRoot = await host.callRpc('dir-annotate', 'pathCreate', {
      repoKey: 'group/member',
      repoRoot: otherRoot,
      path: 'nested/from-root',
      kind: 'dir',
    });
    assert.equal(byRoot.path, 'nested/from-root');
    assert.ok(existsSync(join(otherRoot, 'nested', 'from-root')));

    // 磁盘上已有的同名文件不能被当作目录覆盖。
    writeFileSync(join(s.appDir, 'blocked'), 'x');
    await assert.rejects(
      () => host.callRpc('dir-annotate', 'pathCreate', { repoKey: REPO, path: 'blocked', kind: 'dir' }, { repoKey: REPO }),
      /目标已存在（文件）/,
    );
  } finally {
    s.reset();
  }
});
