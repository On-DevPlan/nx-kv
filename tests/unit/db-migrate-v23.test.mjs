// v23 迁移：把「搬队列」写下的 reopen 边改标为 move。
//
// 这一版的判据最容易写错的地方是「反馈 + 改归属」——那条路径的新任务**也**带
// ext_move_from，只有旧任务的 ext_superseded_by 能把它与搬队列区分开。本测试
// 用三种形状同时压一遍，任何一个判据漏掉都会在这里翻红。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';
import { migrate } from '../../src/core/db/migrator.js';
import { buildV1Sample } from '../fixtures/db-samples.mjs';

const AT = Date.UTC(2026, 11, 1, 2, 0, 0);

function topicKeyOf(cwd) {
  return createHash('sha1').update('|' + String(cwd).toLowerCase(), 'utf8').digest('hex').slice(0, 16);
}

/** 建 v1 schema → 升到 v22 → 造三条不同形状的 reopen 边。 */
async function seedV22() {
  const s = await createTestStore({ open: false, importLegacy: false });
  buildV1Sample(s);
  const db = s.core.openRaw(s.dbPath);
  migrate(db, {
    from: 1,
    to: 22,
    context: { attachmentsRoot: join(s.appDir, 'attachments'), docsDir: join(s.appDir, 'docs'), atMs: AT },
  });
  assert.equal(db.get('PRAGMA user_version').user_version, 22, '前置：库停在 v22');

  const cwd = 'D:/tmp/v23-proj';
  const key = topicKeyOf(cwd);
  db.run(
    `INSERT INTO repos (key, type, name, description, path, remote, sort_order, ext, state, version,
                        deleted_at, created_at, updated_at)
     VALUES ('local/v23', 'repo', 'v23', '', :cwd, '', 0, '{}', '', 0, NULL, :at, :at)`,
    { cwd, at: AT }
  );
  db.run(
    `INSERT INTO topics (key, repo_key, cwd, group_key, name, next_seq, ext, state, version,
                         deleted_at, created_at, updated_at)
     VALUES (:k, 'local/v23', :cwd, NULL, 'v23', 9, '{}', '', 0, NULL, :at, :at)`,
    { k: key, cwd, at: AT }
  );
  const topic = db.get('SELECT id FROM topics WHERE key = :k', { k: key });

  const insTask = (seq, ext) =>
    db.run(
      `INSERT INTO tasks (repo_topic_id, seq, type, status, version, body, ext, feedback, feedback_at,
                          from_src, blocks_following, claimed_at, done_at, round, deleted_at,
                          created_at, updated_at)
       VALUES (:t, :s, '', 'cancelled', 0, '# 任务', :ext, '', NULL, '', 0, NULL, NULL, 1, NULL, :at, :at)`,
      { t: topic.id, s: seq, ext: JSON.stringify(ext), at: AT }
    );
  const idOf = (seq) => db.get('SELECT id FROM tasks WHERE repo_topic_id = :t AND seq = :s', { t: topic.id, s: seq }).id;
  const link = (src, dst, type = 'reopen') =>
    db.run(
      `INSERT INTO task_links (src_id, dst_id, type, note, created_at) VALUES (:s, :d, :ty, '', :at)`,
      { s: idOf(src), d: idOf(dst), ty: type, at: AT }
    );

  // ① 搬队列：新旧双向都带 ext_move_from，旧任务无 superseded_by（seq 1 → 2）
  insTask(1, { ext_move_from: { key, seq: 2, at: '2026-12-01 10:00:00' } });
  insTask(2, { ext_move_from: { key, seq: 1, at: '2026-12-01 10:00:00' } });
  link(2, 1);

  // ② 反馈 + 改归属：新任务带 ext_move_from，旧任务带 superseded_by（seq 3 → 4）
  insTask(3, { ext_superseded_by: 4 });
  insTask(4, { ext_move_from: { key: 'local/other', seq: 3, at: '2026-12-01 10:00:00' } });
  link(4, 3);

  // ③ 普通反馈：新旧都不带 ext_move_from（seq 5 → 6）
  insTask(5, { ext_superseded_by: 6 });
  insTask(6, {});
  link(6, 5);

  return { s, db, idOf, key };
}

test('v23：只有搬队列那条边改成 move，「反馈 + 改归属」保持 reopen', async () => {
  const { s, db, idOf } = await seedV22();
  try {
    migrate(db, { from: 22, to: 23, context: { atMs: AT } });
    assert.equal(db.get('PRAGMA user_version').user_version, 23);

    const typeOf = (dstSeq) =>
      db.get('SELECT type FROM task_links WHERE dst_id = :id', { id: idOf(dstSeq) }).type;

    assert.equal(typeOf(1), 'move', '① 双向 move_from 且无 superseded_by → 搬队列');
    assert.equal(typeOf(3), 'reopen', '② 旧任务带 superseded_by → 是反馈，不能被当成搬队列');
    assert.equal(typeOf(5), 'reopen', '③ 普通反馈不动');

    // 数据一条不少（backfill 只改 type，不改行数）
    const total = db.get('SELECT count(*) AS n FROM task_links WHERE dst_id IN (:a, :b, :c)', {
      a: idOf(1), b: idOf(3), c: idOf(5),
    });
    assert.equal(Number(total.n), 3);
  } finally {
    s.core.closeDb();
  }
});

test('v23：扩容后的 CHECK 接受 move、拒绝未知类型', async () => {
  const { s, db, idOf } = await seedV22();
  try {
    migrate(db, { from: 22, to: 23, context: { atMs: AT } });
    // seq 3 目前只作为 dst（没有以它为 src 的边，ux_task_links_parent 不冲突）
    const ins = (type) =>
      db.run('INSERT INTO task_links (src_id, dst_id, type, note, created_at) VALUES (:s, :d, :t, \'\', :at)', {
        s: idOf(3), d: idOf(1), t: type, at: AT,
      });

    ins('move');
    assert.equal(
      db.get('SELECT type FROM task_links WHERE src_id = :s AND dst_id = :d', { s: idOf(3), d: idOf(1) }).type,
      'move'
    );
    assert.throws(() => ins('nonsense'), /CHECK|constraint/i, '未知类型必须被 CHECK 拒绝');
  } finally {
    s.core.closeDb();
  }
});
