// 版本样本库迁移测试：v1 → 当前版本，数据条数与关键字段必须对得上。
//
// 这是「历史版本可测试」的最小机制：样本库由 tests/fixtures/db-samples.mjs
// 构造（不提交二进制），任意历史版本都应该能在同一套夹具上加一条构造脚本。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';
import { buildV1Sample, SAMPLE } from '../fixtures/db-samples.mjs';
import { CURRENT_SCHEMA_VERSION } from '../../src/core/db/version.js';
import {
  describeEdges,
  planMigrationPath,
} from '../../src/core/db/migrations/index.js';
import { migrate } from '../../src/core/db/migrator.js';

test('迁移映射表：直接边 / 组合边 / 缺边与降级都要明确报错', () => {
  assert.deepEqual(
    planMigrationPath(1, 2).map((s) => `${s.from}->${s.to}`),
    ['1->2']
  );
  assert.deepEqual(
    planMigrationPath(0, CURRENT_SCHEMA_VERSION).map((s) => `${s.from}->${s.to}`),
    ['0->1', '1->2', '2->3', '3->4', '4->5', '5->6', '6->7', '7->8', '8->9', '9->10', '10->11', '11->12', '12->13', '13->14', '14->15', '15->16', '16->17', '17->18', '18->19', '19->20', '20->21', '21->22', '22->23', '23->24', '24->25', '25->26', '26->27', '27->28']
  );
  const composed = describeEdges().find((e) => e.from === 0 && e.to === 2);
  assert.ok(composed, '0→2 组合边必须显式登记');
  assert.equal(composed.kind, 'composed');
  assert.deepEqual(composed.via, [0, 1, 2]);
  assert.throws(() => planMigrationPath(2, 1), /不支持降级/);
  assert.throws(() => planMigrationPath(CURRENT_SCHEMA_VERSION, CURRENT_SCHEMA_VERSION + 1), /缺少迁移边/); // 未来版本还没写边
});

test('v1 样本库 → 当前版本：条数与关键字段正确、可重复', async () => {
  const s = await createTestStore({ open: false, importLegacy: false });
  const oldAtt = process.env.NX_KV_ATTACHMENTS;
  const oldDocs = process.env.NX_KV_DOCS_DIR;
  process.env.NX_KV_ATTACHMENTS = join(s.appDir, 'attachments');
  process.env.NX_KV_DOCS_DIR = join(s.appDir, 'docs');
  try {
    buildV1Sample(s);
    s.db = s.core.openStore({ path: s.dbPath, appDir: s.appDir, importLegacyData: false });

    assert.equal(s.db.get('PRAGMA user_version').user_version, CURRENT_SCHEMA_VERSION);
    for (const t of ['attachments', 'task_attach', 'ref_attach']) {
      assert.ok(s.db.get("SELECT name FROM sqlite_master WHERE type='table' AND name=:t", { t }), `缺表 ${t}`);
    }
    for (const t of ['task_refs', 'ref_relations']) {
      assert.ok(!s.db.get("SELECT name FROM sqlite_master WHERE type='table' AND name=:t", { t }), `旧表应删除 ${t}`);
    }

    // 资源：报表文件 + manifest 孤儿 + URL + 内部任务引用 = 4
    assert.equal(s.db.get('SELECT count(*) AS c FROM attachments').c, 4);
    // 关系：任务 1 的 fileId 去重后 1 条 + URL 1 条；任务 2 的内部任务引用 1 条
    assert.equal(s.db.get('SELECT count(*) AS c FROM task_attach').c, 3);
    assert.equal(
      s.db.get("SELECT count(*) AS c FROM task_attach WHERE attachment_id = :id", { id: SAMPLE.fileId }).c,
      1,
      '同一正文里出现两次的 fileId 必须合并成一条关系'
    );
    // 文档：md 里的 URL 落 reference 边
    assert.equal(s.db.get('SELECT count(*) AS c FROM ref_attach').c, 1);

    // manifest 里有、正文没引用的文件 → 无关系资源（孤儿），不能误挂到任务上
    assert.equal(
      s.db.get('SELECT count(*) AS c FROM task_attach WHERE attachment_id = :id', { id: SAMPLE.orphanId }).c,
      0
    );
    assert.ok(s.db.get('SELECT id FROM attachments WHERE id = :id', { id: SAMPLE.orphanId }), '孤儿资源行应保留');

    const file = s.db.get('SELECT local_path, storage, size FROM attachments WHERE id = :id', { id: SAMPLE.fileId });
    assert.ok(existsSync(file.local_path), `manifest 迁移的 local_path 必须真实存在: ${file.local_path}`);
    assert.equal(file.storage, 'local');
    assert.equal(file.size, 12);

    // 文档树被登记（refs 至少包含样本 md）
    assert.ok(
      s.db.get('SELECT id FROM refs WHERE locator = :loc', { loc: SAMPLE.docRel }),
      'docs 树里的 md 必须迁进 refs'
    );

    // 再跑一次：幂等（user_version 已是最新 → 无新步骤，数据不变）
    const before = [
      s.db.get('SELECT count(*) AS c FROM attachments').c,
      s.db.get('SELECT count(*) AS c FROM task_attach').c,
      s.db.get('SELECT count(*) AS c FROM ref_attach').c,
    ];
    s.core.closeDb();
    s.db = s.core.openStore({ path: s.dbPath, appDir: s.appDir, importLegacyData: false });
    const after = [
      s.db.get('SELECT count(*) AS c FROM attachments').c,
      s.db.get('SELECT count(*) AS c FROM task_attach').c,
      s.db.get('SELECT count(*) AS c FROM ref_attach').c,
    ];
    assert.deepEqual(after, before, '重复迁移必须幂等');
  } finally {
    s.reset();
    if (oldAtt === undefined) delete process.env.NX_KV_ATTACHMENTS;
    else process.env.NX_KV_ATTACHMENTS = oldAtt;
    if (oldDocs === undefined) delete process.env.NX_KV_DOCS_DIR;
    else process.env.NX_KV_DOCS_DIR = oldDocs;
  }
});

// v27 的翻车教训（2026-12-03 真机迁移失败）：归一绝不能先对旧表 UPDATE——旧表 CHECK
// 还认 reopen 不认 feedback，UPDATE 自己就撞约束。必须在复制阶段用 CASE 归一。
// 这条测试锁的是**真实升级路径**（v26 库 + 存量 reopen 行），全新建库测不出它。
test('v26 → v27：存量 reopen 行在复制阶段归一为 feedback，其他类型原样保留', async () => {
  const s = await createTestStore({ open: false, importLegacy: false });
  try {
    const db = s.core.openRaw(s.dbPath);
    // 0→26 会跑 v2 数据迁移（manifest/docs 搬家），context 口径与 bootstrap.ts 一致
    migrate(db, {
      to: 26,
      context: { attachmentsRoot: join(s.appDir, 'attachments'), docsDir: join(s.appDir, 'docs'), atMs: Date.now() },
    });

    // 种 v26 形态的边（reopen 尚是合法值）。FK 挂 tasks —— 种边时先关本连接的 FK，
    // 迁移事务里 defer_foreign_keys + v27 复制不产生新引用，不受影响。
    db.exec('PRAGMA foreign_keys = OFF');
    db.run(
      "INSERT INTO task_links (src_id, dst_id, type, created_at) VALUES " +
        "(101, 100, 'reopen', 1111), (102, 100, 'comment', 2222), (103, 100, 'fork', 3333)"
    );

    migrate(db, { to: 27 }); // 停在 v27，测本步的归一（v28 是下一个用例的事）

    assert.equal(db.get('PRAGMA user_version').user_version, 27);
    const rows = db.get(
      "SELECT count(*) AS c, sum(type = 'feedback') AS fb, sum(type = 'comment') AS cm, sum(type = 'fork') AS fk FROM task_links"
    );
    assert.deepEqual({ c: rows.c, fb: rows.fb, cm: rows.cm, fk: rows.fk }, { c: 3, fb: 1, cm: 1, fk: 1 });
    assert.ok(!db.get("SELECT 1 FROM task_links WHERE type = 'reopen'"), 'reopen 必须清零');

    // 行身不动：归一只改 type，父子方向与时间原样
    const edge = db.get('SELECT src_id, dst_id, created_at FROM task_links WHERE type = :t', { t: 'feedback' });
    assert.deepEqual({ src: edge.src_id, dst: edge.dst_id, at: edge.created_at }, { src: 101, dst: 100, at: 1111 });

    // 新 CHECK 生效：reopen 已不可写；一父唯一索引在位
    assert.throws(() => db.run("INSERT INTO task_links VALUES (104, 100, 'reopen', 4444)"), /CHECK/);
    assert.ok(db.get("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'ux_task_links_parent'"));
  } finally {
    s.reset();
  }
});

// v28 定案：搬队列退出谱系表（原地换归属，不写边）。历史 move 边在迁移里重指回填——
// 墓碑行的出入边改挂到活行，链史连续；墓碑行保留（旧地址 show 指引靠 ext_move_from）。
test('v27 → v28：move 边重指回填，CHECK 收三值', async () => {
  const s = await createTestStore({ open: false, importLegacy: false });
  try {
    const db = s.core.openRaw(s.dbPath);
    migrate(db, {
      to: 27,
      context: { attachmentsRoot: join(s.appDir, 'attachments'), docsDir: join(s.appDir, 'docs'), atMs: Date.now() },
    });
    db.exec('PRAGMA foreign_keys = OFF');
    // 种 v27 形态：P(100) → T(101, 搬家前的墓碑) → M(201, 搬家后的活行)；S(202) 是 T 的评论旁支
    //   task_links: (201→101 move) / (101→100 feedback) / (202→101 comment)
    db.run(
      "INSERT INTO task_links (src_id, dst_id, type, created_at) VALUES " +
        "(201, 101, 'move', 111), (101, 100, 'feedback', 222), (202, 101, 'comment', 333)"
    );

    migrate(db); // 27 → 28

    assert.equal(db.get('PRAGMA user_version').user_version, 28);
    assert.equal(db.get("SELECT count(*) AS c FROM task_links WHERE type = 'move'").c, 0, 'move 边退役');
    const types = db.get("SELECT group_concat(src_id || '->' || dst_id || ':' || type, ',') AS s FROM task_links").s;
    assert.equal(
      types,
      '201->100:feedback,202->201:comment',
      '墓碑行的出入边重指到活行，谱系连续',
    );
    // 新 CHECK 生效：move 已不可写
    assert.throws(() => db.run("INSERT INTO task_links VALUES (203, 100, 'move', 4444)"), /CHECK/);
  } finally {
    s.reset();
  }
});
