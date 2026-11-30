// 边表的 SQL 面：建表幂等、一父约束、树查询（递归 CTE）、迁移边不进树。
//
// 用宿主真实连接（node:sqlite）跑，不用假实现——SQL 正确性只能这样验。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

const TREE = '../../packages/plugin-feedback/src/server/tree/index.ts';

async function withDb(fn) {
  const s = await createTestStore();
  try {
    const { db } = await import('../../src/modules/localtask/infra/repo/open.ts');
    const model = await import(TREE);
    model.migrate(db(), 0);
    await fn({ db: db(), model });
  } finally {
    s.reset?.();
  }
}

test('migrate 幂等：重复执行不报错，版本号稳定', async () => {
  await withDb(({ db, model }) => {
    const v1 = model.migrate(db, 0);
    const v2 = model.migrate(db, v1);
    assert.equal(v1, model.FEEDBACK_SCHEMA_VERSION);
    assert.equal(v2, v1);
    assert.ok(db.get("SELECT name FROM sqlite_master WHERE name='plugin_feedback_edge'"));
  });
});

// 钉子：边表只回答「谁由谁派生」。
// 用户输入（反馈正文 / 划选原文）已经由 compose() 落进子任务正文，
// 表里再存一份就是第二真相（宿主 task_links.note 的教训：那列没人读还常年不一致）。
// 有人想加回缓存列时，先来这条断言上撞一下。
test('边表列集合固定：没有 note / quote / title / body 之类的内容缓存列', async () => {
  await withDb(({ db }) => {
    const cols = db.all('PRAGMA table_info(plugin_feedback_edge)').map((r) => String(r.name));
    assert.deepEqual(cols.sort(), [
      'child_key', 'child_seq', 'created_at', 'id', 'kind',
      'parent_key', 'parent_seq', 'round', 'state',
    ]);
  });
});

test('一父约束：同一个 child 不能挂到第二个 parent', async () => {
  await withDb(({ db, model }) => {
    const edges = model.feedbackEdges(db);
    const child = { topicKey: 'repo:a', seq: 2 };
    const id1 = edges.insertIntent({ kind: 'reopen', parent: { topicKey: 'repo:a', seq: 1 }, round: 2, createdAt: 1 });
    edges.bindChild(id1, child);
    edges.settle(id1, 'done');

    const id2 = edges.insertIntent({ kind: 'comment', parent: { topicKey: 'repo:a', seq: 9 }, round: 2, createdAt: 2 });
    assert.throws(() => edges.bindChild(id2, child), /唯一约束|UNIQUE|constraint/i);
  });
});

test('树查询：childrenOf 只给 done 的边；ancestorsOf 一路向上', async () => {
  await withDb(({ db, model }) => {
    const edges = model.feedbackEdges(db);
    const add = (kind, parent, child, state = 'done') => {
      const id = edges.insertIntent({ kind, parent, round: 2, createdAt: Date.now() });
      if (child) edges.bindChild(id, child);
      edges.settle(id, state);
      return id;
    };
    const A = { topicKey: 'repo:a', seq: 1 };
    const B = { topicKey: 'repo:a', seq: 2 };
    const C = { topicKey: 'repo:a', seq: 3 };
    const D = { topicKey: 'repo:b', seq: 8 };
    add('reopen', A, B); // A → B
    add('comment', B, C); // B → C
    add('reopen', C, D); // C → D（跨队列）
    add('reopen', D, { topicKey: 'repo:b', seq: 10 }, 'failed'); // 失败：不进树

    assert.deepEqual(edges.childrenOf(A).map((e) => e.child.seq), [2], 'A 只有一个子');
    assert.deepEqual(edges.childrenOf(D), [], '失败结案的边不进树');

    const up = edges.ancestorsOf(D);
    assert.deepEqual(
      up.map((e) => `${e.parent.topicKey}:${e.parent.seq}`),
      ['repo:a:3', 'repo:a:2', 'repo:a:1'],
      '祖先路径由近到远（含跨队列一段）',
    );

    const down = edges.subtreeOf(A);
    assert.deepEqual(down.map((e) => `${e.parent.seq}>${e.child.seq}`).sort(), ['1>2', '2>3', '3>8'].sort());
  });
});

test('findEdge：同 parent+child+kind 可查重（幂等写入的前置判断）', async () => {
  await withDb(({ db, model }) => {
    const edges = model.feedbackEdges(db);
    const parent = { topicKey: 'repo:a', seq: 1 };
    const child = { topicKey: 'repo:a', seq: 2 };
    assert.equal(edges.findEdge(parent, child, 'reopen'), null);
    const id = edges.insertIntent({ kind: 'reopen', parent, round: 2, createdAt: 1 });
    edges.bindChild(id, child);
    edges.settle(id, 'done');
    assert.ok(edges.findEdge(parent, child, 'reopen'));
  });
});

// v1 建表时带了 note / quote 两列，但从没有写入方（反馈正文与划选原文都由 compose()
// 落进子任务正文）。旧库因为 CREATE TABLE IF NOT EXISTS 不会重建，列一直留着 → v2 重建删掉。
test('v1 旧表升级到 v2：删 note / quote，数据与 id 保留，move 行丢弃', async () => {
  const s = await createTestStore();
  try {
    const { db } = await import('../../src/modules/localtask/infra/repo/open.ts');
    const model = await import(TREE);
    const conn = db();

    conn.exec(`
      CREATE TABLE plugin_feedback_edge (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        kind        TEXT    NOT NULL CHECK (kind IN ('reopen','comment','fork','move')),
        parent_key  TEXT    NOT NULL,
        parent_seq  INTEGER NOT NULL,
        child_key   TEXT,
        child_seq   INTEGER,
        round       INTEGER NOT NULL DEFAULT 1,
        quote       TEXT,
        note        TEXT,
        state       TEXT    NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','done','failed')),
        created_at  INTEGER NOT NULL
      );
      INSERT INTO plugin_feedback_edge
        (kind, parent_key, parent_seq, child_key, child_seq, round, quote, note, state, created_at)
        VALUES ('reopen','repo:a',1,'repo:a',2,2,'划选原文','旧说明','done',100),
               ('comment','repo:a',2,'repo:a',3,3,'','','done',200),
               ('move','repo:a',3,'repo:a',4,1,'','','done',300);
      CREATE UNIQUE INDEX ux_feedback_edge_child
        ON plugin_feedback_edge (child_key, child_seq) WHERE child_key IS NOT NULL;
    `);

    assert.equal(model.migrate(conn, 1), 2);

    const cols = conn.all('PRAGMA table_info(plugin_feedback_edge)').map((r) => String(r.name)).sort();
    assert.deepEqual(cols, [
      'child_key', 'child_seq', 'created_at', 'id', 'kind',
      'parent_key', 'parent_seq', 'round', 'state',
    ]);
    assert.deepEqual(
      conn.all('SELECT kind, round, state FROM plugin_feedback_edge ORDER BY id').map((r) => `${r.kind}:${r.round}:${r.state}`),
      ['reopen:2:done', 'comment:3:done'],
      'move 行无承载被丢弃，其余字段原样',
    );
    assert.equal(conn.get('SELECT max(id) AS m FROM plugin_feedback_edge').m, 2, 'id 保留');

    // 一父约束随重建恢复；后续插入 id 继续增长
    assert.ok(conn.get("SELECT name FROM sqlite_master WHERE type='index' AND name='ux_feedback_edge_child'"));
    const edges = model.feedbackEdges(conn);
    const id = edges.insertIntent({ kind: 'reopen', parent: { topicKey: 'repo:b', seq: 1 }, round: 1, createdAt: 400 });
    assert.ok(id > 2, 'AUTOINCREMENT 接着旧 max(id) 走');
    assert.throws(() => edges.bindChild(id, { topicKey: 'repo:a', seq: 2 }), /唯一约束|UNIQUE|constraint/i);

    assert.equal(model.migrate(conn, 1), 2, '重复升级幂等');
  } finally {
    s.reset?.();
  }
});
