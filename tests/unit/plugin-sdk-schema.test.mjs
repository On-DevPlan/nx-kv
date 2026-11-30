// SDK 的声明式建表原语：ensureTable 必须让「改声明」自动变成「改结构」。
//
// 背景（本文件存在的理由）：CREATE TABLE IF NOT EXISTS 对已存在的表是空操作，
// 于是「改了 DDL 但忘了写迁移」在插件侧完全静默——老库永远旧结构，零报错。
// 这些用例逐条钉住「声明变了 → 结构就跟上」，包括 SQL 层看不出但语义变了的 CHECK。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

const SDK = '../../packages/plugin-sdk/src/schema.ts';

async function withDb(fn) {
  const s = await createTestStore();
  try {
    const { db } = await import('../../src/modules/localtask/infra/repo/open.ts');
    const sdk = await import(SDK);
    await fn({ db: db(), sdk });
  } finally {
    s.reset?.();
  }
}

/** 基准 spec：v1 形态（多余列 + 旧 CHECK + 旧索引）。 */
function specV1() {
  return {
    name: 'plugin_demo_items',
    columns: [
      { name: 'id', type: 'INTEGER', pk: true, autoIncrement: true },
      { name: 'kind', type: 'TEXT', notNull: true, check: "kind IN ('a','b')" },
      { name: 'label', type: 'TEXT', notNull: true, default: "''" },
      { name: 'legacy_note', type: 'TEXT' },
      { name: 'created_at', type: 'INTEGER', notNull: true },
    ],
    indexes: [{ name: 'ix_demo_label', columns: ['label'] }],
  };
}

/** v2 形态：删 legacy_note、CHECK 收窄、多一个唯一索引。 */
function specV2() {
  return {
    name: 'plugin_demo_items',
    columns: [
      { name: 'id', type: 'INTEGER', pk: true, autoIncrement: true },
      { name: 'kind', type: 'TEXT', notNull: true, check: "kind IN ('a','b','c')" },
      { name: 'label', type: 'TEXT', notNull: true, default: "''" },
      { name: 'created_at', type: 'INTEGER', notNull: true },
    ],
    indexes: [
      { name: 'ix_demo_label', columns: ['label'] },
      { name: 'ux_demo_kind_label', columns: ['kind', 'label'], unique: true },
    ],
  };
}

test('空库：建表 + 建索引，二次调用不重建', async () => {
  await withDb(({ db, sdk }) => {
    const first = sdk.ensureTable(db, specV1());
    assert.equal(first.created, true);
    assert.equal(first.rebuilt, false);

    const again = sdk.ensureTable(db, specV1());
    assert.equal(again.created, false);
    assert.equal(again.rebuilt, false, '结构没变就不该重建（否则每次启动都搬一遍数据）');

    const cols = db.all('PRAGMA table_info(plugin_demo_items)').map((r) => String(r.name));
    assert.deepEqual(cols, ['id', 'kind', 'label', 'legacy_note', 'created_at']);
    assert.ok(db.get("SELECT name FROM sqlite_master WHERE type='index' AND name='ix_demo_label'"));
  });
});

test('声明加列：自动重建，旧行保留，新列取默认值', async () => {
  await withDb(({ db, sdk }) => {
    sdk.ensureTable(db, specV1());
    db.exec(`INSERT INTO plugin_demo_items (kind, label, legacy_note, created_at) VALUES ('a','x','旧说明',100)`);

    const v2 = specV2();
    v2.columns.splice(3, 0, { name: 'priority', type: 'INTEGER', notNull: true, default: '0' });
    const r = sdk.ensureTable(db, v2);
    assert.equal(r.rebuilt, true);
    assert.deepEqual(r.dropped, ['legacy_note']);

    const row = db.get('SELECT kind, label, priority, created_at FROM plugin_demo_items');
    assert.deepEqual({ ...row }, { kind: 'a', label: 'x', priority: 0, created_at: 100 }, '数据按列名交集搬过来');
  });
});

test('声明删列：重建后列消失，数据不串列', async () => {
  await withDb(({ db, sdk }) => {
    sdk.ensureTable(db, specV1());
    db.exec(`INSERT INTO plugin_demo_items (kind, label, legacy_note, created_at) VALUES ('b','y','该丢',200)`);

    const r = sdk.ensureTable(db, specV2());
    assert.equal(r.rebuilt, true);
    assert.deepEqual(r.dropped, ['legacy_note']);
    assert.deepEqual(db.all('PRAGMA table_info(plugin_demo_items)').map((x) => String(x.name)), [
      'id', 'kind', 'label', 'created_at',
    ]);
    const row = db.get('SELECT kind, label, created_at FROM plugin_demo_items');
    assert.deepEqual({ ...row }, { kind: 'b', label: 'y', created_at: 200 });
  });
});

test('CHECK 改了也要重建：列集合没变，但约束语义变了', async () => {
  await withDb(({ db, sdk }) => {
    sdk.ensureTable(db, specV1());
    // v1 的 CHECK 只认 a/b；清掉 legacy_note 之外的差异，单看 CHECK
    const onlyCheck = specV1();
    onlyCheck.columns = onlyCheck.columns.filter((c) => c.name !== 'legacy_note');
    onlyCheck.columns[1].check = "kind IN ('a','b','c')";
    const r = sdk.ensureTable(db, onlyCheck);
    assert.equal(r.rebuilt, true, '列一样但 CHECK 变了 → 必须重建（IF NOT EXISTS 这时什么都不做）');

    db.exec(`INSERT INTO plugin_demo_items (kind, label, created_at) VALUES ('c','z',300)`);
    assert.equal(db.get("SELECT count(*) AS n FROM plugin_demo_items WHERE kind='c'").n, 1);
  });
});

test('索引定义变了：只重建索引，不动表与数据', async () => {
  await withDb(({ db, sdk }) => {
    sdk.ensureTable(db, specV1());
    db.exec(`INSERT INTO plugin_demo_items (kind, label, legacy_note, created_at) VALUES ('a','x','',100)`);

    const spec = specV1();
    spec.indexes = [{ name: 'ix_demo_label', columns: ['label'], unique: true }];
    const r = sdk.ensureTable(db, spec);
    assert.equal(r.rebuilt, false, '表结构没变，不该整表重建');
    const row = db.get("SELECT sql FROM sqlite_master WHERE name='ix_demo_label'");
    assert.match(String(row.sql), /UNIQUE/);
    assert.equal(db.get('SELECT count(*) AS n FROM plugin_demo_items').n, 1);
  });
});

test('AUTOINCREMENT 续号：重建后 max(id) 保留，新行接着涨', async () => {
  await withDb(({ db, sdk }) => {
    sdk.ensureTable(db, specV1());
    db.exec(
      `INSERT INTO plugin_demo_items (id, kind, label, legacy_note, created_at) VALUES (7,'a','x','',100),
                                                                                   (9,'b','y','',200)`,
    );
    const r = sdk.ensureTable(db, specV2());
    assert.equal(r.rebuilt, true);
    assert.equal(db.get('SELECT max(id) AS m FROM plugin_demo_items').m, 9);
    const id = db.run(`INSERT INTO plugin_demo_items (kind, label, created_at) VALUES ('a','z',300)`).lastInsertRowid;
    assert.ok(Number(id) > 9, `新 id 必须大于旧 max(id)，实际 ${id}`);
  });
});

test('旧库是手写 DDL：纯格式差异不重建，实质差异只重建一次', async () => {
  await withDb(({ db, sdk }) => {
    // 手写建表：标识符带双引号、缩进不同 —— 语义等价，不该白搬一次数据
    db.exec(`CREATE TABLE "plugin_demo_items" (
        "id" INTEGER PRIMARY KEY AUTOINCREMENT,
        "kind" TEXT NOT NULL CHECK (kind IN ('a','b')),
        "label" TEXT NOT NULL DEFAULT '',
        "legacy_note" TEXT,
        "created_at" INTEGER NOT NULL
      )`);
    assert.equal(sdk.ensureTable(db, specV1()).rebuilt, false, '引号 / 空白差异不算结构差异');

    // 实质差异（CHECK 收窄）→ 重建一次；重建后文本必须稳定，否则每次激活都搬数据
    const changed = specV1();
    changed.columns[1].check = "kind IN ('a','b','c')";
    assert.equal(sdk.ensureTable(db, changed).rebuilt, true);
    assert.equal(sdk.ensureTable(db, changed).rebuilt, false, '第二次必须稳定');
  });
});

test('建表失败整体回滚：不留半张表、旧表原样', async () => {
  await withDb(({ db, sdk }) => {
    sdk.ensureTable(db, specV1());
    db.exec(`INSERT INTO plugin_demo_items (kind, label, legacy_note, created_at) VALUES ('a','x','',100)`);

    const bad = specV2();
    bad.indexes = [{ name: 'ux_demo_kind_label', columns: ['kind', 'no_such_col'], unique: true }];
    assert.throws(() => sdk.ensureTable(db, bad), /no_such_col|no such column/i);

    assert.ok(db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='plugin_demo_items'"));
    assert.equal(db.get('SELECT count(*) AS n FROM plugin_demo_items').n, 1, '失败不能丢数据');
    assert.equal(db.get("SELECT name FROM sqlite_master WHERE name='plugin_demo_items__nxkv_rebuild'"), null);
  });
});

test('keepWhere：重建时淘汰进不了新约束的旧行，并报告丢了多少', async () => {
  await withDb(({ db, sdk }) => {
    sdk.ensureTable(db, specV1());
    // v1 的 CHECK 只认 a/b，先塞一条手工放宽约束后的历史行
    db.exec(`INSERT INTO plugin_demo_items (kind, label, legacy_note, created_at) VALUES ('a','keep','',100)`);
    db.exec(`INSERT INTO plugin_demo_items (kind, label, legacy_note, created_at) VALUES ('b','keep2','',200)`);

    const spec = specV1();
    spec.columns = spec.columns.filter((c) => c.name !== 'legacy_note');
    spec.columns[1].check = "kind IN ('a')";
    spec.keepWhere = "kind IN ('a')";
    const r = sdk.ensureTable(db, spec);
    assert.equal(r.rebuilt, true);
    assert.equal(r.droppedRows, 1, '被过滤的行要报数，插件据此打 warn');
    assert.equal(db.get('SELECT count(*) AS n FROM plugin_demo_items').n, 1);
    assert.equal(db.get("SELECT label FROM plugin_demo_items WHERE kind='a'").label, 'keep');
  });
});

test('ensureTables：一批表依次对账，任一失败即抛出', async () => {
  await withDb(({ db, sdk }) => {
    const out = sdk.ensureTables(db, [
      specV1(),
      { name: 'plugin_demo_meta', columns: [{ name: 'k', type: 'TEXT', pk: true }, { name: 'v', type: 'TEXT' }] },
    ]);
    assert.deepEqual(out.map((r) => r.table), ['plugin_demo_items', 'plugin_demo_meta']);
    assert.deepEqual(sdk.ensureTables(db, [specV1()]).map((r) => r.rebuilt), [false]);
  });
});
