// v24 迁移：`task_links.type` 删掉历史别名 `feedback`（并入 `reopen`）。
//
// 这一版的风险不在「删」而在「删漏」：CHECK 收紧后，任何残留 feedback 行都会在
// 重建拷贝时被拒，整个迁移事务失败、库停在 v23。所以本测试先造出 0 行时的干净路径
// 之外的**脏路径**——库里有 feedback 边——再断言三件事：
//   ① 边还在（不丢行）、type 已并入 reopen、note / 时间原样保留；
//   ② 新 CHECK 拒收 feedback；
//   ③ 新 CHECK 仍放行 move / fork（v23 刚加的不能被这次重建弄丢）。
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

/** 建 v1 schema → 升到 v23（CHECK 仍允许 feedback）→ 造一条 feedback 边 + 一条 move 边。 */
async function seedV23() {
  const s = await createTestStore({ open: false, importLegacy: false });
  buildV1Sample(s);
  const db = s.core.openRaw(s.dbPath);
  migrate(db, {
    from: 1,
    to: 23,
    context: { attachmentsRoot: join(s.appDir, 'attachments'), docsDir: join(s.appDir, 'docs'), atMs: AT },
  });
  assert.equal(db.get('PRAGMA user_version').user_version, 23, '前置：库停在 v23');

  const cwd = 'D:/tmp/v24-proj';
  const key = topicKeyOf(cwd);
  db.run(
    `INSERT INTO repos (key, type, name, description, path, remote, sort_order, ext, state, version,
                        deleted_at, created_at, updated_at)
     VALUES ('local/v24', 'repo', 'v24', '', :cwd, '', 0, '{}', '', 0, NULL, :at, :at)`,
    { cwd, at: AT }
  );
  db.run(
    `INSERT INTO topics (key, repo_key, cwd, group_key, name, next_seq, ext, state, version,
                         deleted_at, created_at, updated_at)
     VALUES (:k, 'local/v24', :cwd, NULL, 'v24', 9, '{}', '', 0, NULL, :at, :at)`,
    { k: key, cwd, at: AT }
  );
  const topic = db.get('SELECT id FROM topics WHERE key = :k', { k: key });

  const insTask = (seq) =>
    db.run(
      `INSERT INTO tasks (repo_topic_id, seq, type, status, version, body, ext, feedback, feedback_at,
                          from_src, blocks_following, claimed_at, done_at, round, deleted_at,
                          created_at, updated_at)
       VALUES (:t, :s, '', 'cancelled', 0, '# 任务', '{}', '', NULL, '', 0, NULL, NULL, 1, NULL, :at, :at)`,
      { t: topic.id, s: seq, at: AT }
    );
  const idOf = (seq) => db.get('SELECT id FROM tasks WHERE repo_topic_id = :t AND seq = :s', { t: topic.id, s: seq }).id;
  const link = (src, dst, type, note) =>
    db.run(
      `INSERT INTO task_links (src_id, dst_id, type, note, created_at) VALUES (:s, :d, :ty, :n, :at)`,
      { s: idOf(src), d: idOf(dst), ty: type, n: note, at: AT }
    );

  for (const seq of [1, 2, 3, 4, 5, 6, 7, 8]) insTask(seq);
  link(2, 1, 'feedback', 'legacy 老值');  // ← 本次要合并掉的
  link(4, 3, 'move', 'moved to local/v24'); // ← v23 新增的，不能被重建弄丢
  link(6, 5, 'reopen', '');                 // ← 对照：本来就正确

  return { s, db, idOf };
}

test('v24：存量 feedback 边并入 reopen，行不丢、note 与时间原样', async () => {
  const { s, db, idOf } = await seedV23();
  try {
    migrate(db, { from: 23, to: 24, context: { atMs: AT } });
    assert.equal(db.get('PRAGMA user_version').user_version, 24);

    const row = db.get('SELECT type, note, created_at AS at FROM task_links WHERE dst_id = :id', { id: idOf(1) });
    assert.equal(row.type, 'reopen', 'feedback 与 reopen 是同一语义，必须合并');
    assert.equal(row.note, 'legacy 老值', 'note 是自由文本，迁移不该改它');
    assert.equal(Number(row.at), AT, '时间不该被改写');

    const total = db.get('SELECT count(*) AS n FROM task_links');
    assert.equal(Number(total.n), 3, '重建不能丢边');

    // 其它类型不受影响
    assert.equal(db.get('SELECT type FROM task_links WHERE dst_id = :id', { id: idOf(3) }).type, 'move');
    assert.equal(db.get('SELECT type FROM task_links WHERE dst_id = :id', { id: idOf(5) }).type, 'reopen');
  } finally {
    s.core.closeDb();
  }
});

test('v24：新 CHECK 拒收 feedback，仍放行 move / fork / comment', async () => {
  const { s, db, idOf } = await seedV23();
  try {
    migrate(db, { from: 23, to: 24, context: { atMs: AT } });
    // ux_task_links_parent 对 src_id 唯一 → 每试一种类型换一个「还没出边」的任务当 src
    const ins = (type, srcSeq, dstSeq) =>
      db.run('INSERT INTO task_links (src_id, dst_id, type, note, created_at) VALUES (:s, :d, :t, \'\', :at)', {
        s: idOf(srcSeq), d: idOf(dstSeq), t: type, at: AT,
      });

    assert.throws(() => ins('feedback', 1, 2), /CHECK|constraint/i, 'feedback 已从词表删除，写入必须被拒');

    const cases = [
      ['move', 1, 2],
      ['fork', 3, 4],
      ['comment', 5, 6],
      ['reopen', 7, 8],
    ];
    for (const [type, src, dst] of cases) {
      ins(type, src, dst);
      assert.equal(
        db.get('SELECT type FROM task_links WHERE src_id = :s', { s: idOf(src) }).type,
        type,
        `${type} 是现行取值，必须仍可写`
      );
    }
  } finally {
    s.core.closeDb();
  }
});
