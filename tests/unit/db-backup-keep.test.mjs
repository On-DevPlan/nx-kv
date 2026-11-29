// `db backup` 的保留策略：保留「最近」N 份必须按 mtime，不能按文件名。
//
// 2026-11-29 实锤：备份目录里同时有 `nxkv-v*`（升级前）与 `nxkv-manual-*`（手动），
// 两者字典序与生成时间无关（'m' < 'v'），旧实现 sort() 后切尾部，会把**刚写好**的
// 手动备份当成最旧的一份删掉 —— 命令报「备份完成」，文件却已经不存在。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';
import { backupDatabase } from '../../src/core/db/migrator.js';

const baseName = (p) => p.split(/[\\/]/).pop();

test('备份保留策略按 mtime 保留最近 N 份，且绝不删刚写的那份', async () => {
  const s = await createTestStore();
  try {
    const dir = join(s.dir, 'backups');
    mkdirSync(dir, { recursive: true });
    // 三份历史备份：按文件名排序 manual 排在 v* 之前，但真实 mtime 更早
    const history = [
      { name: 'nxkv-manual-20200101-000000.db', at: new Date('2020-01-01T00:00:00Z') },
      { name: 'nxkv-v2-20200102-000000.db', at: new Date('2020-01-02T00:00:00Z') },
      { name: 'nxkv-v3-20200103-000000.db', at: new Date('2020-01-03T00:00:00Z') },
    ];
    for (const f of history) {
      const p = join(dir, f.name);
      writeFileSync(p, 'placeholder');
      utimesSync(p, f.at, f.at);
    }

    const out = backupDatabase(s.db, { dir, tag: 'nxkv-manual-20261129-000000', keep: 2 });
    const mine = baseName(out.path);

    assert.ok(existsSync(out.path), '刚写的备份必须还在');
    assert.ok(statSync(out.path).size > 0, '刚写的备份必须非空');
    assert.ok(!out.removed.includes(mine), '刚写的备份不许出现在 removed 里');
    // keep=2 → 留下「本次 + mtime 最新的历史（v3）」；更早的两份被清掉
    assert.deepEqual(out.removed.sort(), ['nxkv-manual-20200101-000000.db', 'nxkv-v2-20200102-000000.db']);
    assert.ok(existsSync(join(dir, 'nxkv-v3-20200103-000000.db')), 'mtime 最新的历史备份应保留');
  } finally {
    s.reset();
  }
});

test('keep=0 表示不清理：历史备份一份都不动', async () => {
  const s = await createTestStore();
  try {
    const dir = join(s.dir, 'backups');
    mkdirSync(dir, { recursive: true });
    const name = 'nxkv-v2-20200102-000000.db';
    writeFileSync(join(dir, name), 'placeholder');

    const out = backupDatabase(s.db, { dir, tag: 'nxkv-manual-20261129-000001', keep: 0 });
    assert.deepEqual(out.removed, []);
    assert.ok(existsSync(join(dir, name)), 'keep=0 时历史备份必须保留');
    assert.ok(existsSync(out.path), '新备份必须存在');
  } finally {
    s.reset();
  }
});
