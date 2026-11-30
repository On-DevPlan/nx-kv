// 边表：树就是这张边表的闭包视图。
//   · 一父约束（ux_feedback_edge_child）= 每个 child 至多一个 parent → 结构上就是树；
//   · 祖先 / 子树靠递归查询现算，不存 root、不建节点表、不缓存标题正文。

import type { PluginDb } from '@nx-kv/plugin-sdk';
import type { DerivationKind, EdgeRow, TaskRef } from './refs.js';

/** 表结构目标版本（宿主记在 plugin_storage_migrations）。 */
export const FEEDBACK_SCHEMA_VERSION = 2;

/** 目标列定义：建表与「删旧列重建」共用一份，避免两处漂移。 */
const EDGE_COLUMNS = `
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        kind        TEXT    NOT NULL CHECK (kind IN ('reopen','comment','fork')),
        parent_key  TEXT    NOT NULL,
        parent_seq  INTEGER NOT NULL,
        child_key   TEXT,
        child_seq   INTEGER,
        round       INTEGER NOT NULL DEFAULT 1,
        state       TEXT    NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','done','failed')),
        created_at  INTEGER NOT NULL
`;

/** 一父约束：只对已回填 child 的行生效（pending 意图行的 child 为空）。 */
const EDGE_INDEXES = `
      CREATE UNIQUE INDEX IF NOT EXISTS ux_feedback_edge_child
        ON plugin_feedback_edge (child_key, child_seq)
        WHERE child_key IS NOT NULL;
      CREATE INDEX IF NOT EXISTS ix_feedback_edge_parent
        ON plugin_feedback_edge (parent_key, parent_seq);
`;

/** 建表 / 升级。幂等：建表与索引都带 IF NOT EXISTS，重复调用无副作用。 */
export function migrate(db: PluginDb, fromVersion: number): number {
  db.exec(`CREATE TABLE IF NOT EXISTS plugin_feedback_edge (${EDGE_COLUMNS})`);
  db.exec(EDGE_INDEXES);
  if (fromVersion < 2) dropContentColumns(db);
  return FEEDBACK_SCHEMA_VERSION;
}

/**
 * v2：删掉 v1 建表时留下的 note / quote 两列。
 *
 * 两列从来没有写入方——反馈正文与划选原文都由 compose() 落进子任务正文，
 * 边上再存一份就是第二真相（宿主 task_links.note 同款问题，已按同一口径删掉）。
 * SQLite 改不了列集合，只能重建；SAVEPOINT 在「宿主已开事务 / 未开事务」两种
 * 情况下都合法，建表 + 搬行 + 换表失败可整体回滚。
 */
function dropContentColumns(db: PluginDb): void {
  const cols = (db.all(`PRAGMA table_info(plugin_feedback_edge)`) || []).map((r) => String(r?.name));
  if (!cols.includes('note') && !cols.includes('quote')) return;

  db.exec('SAVEPOINT feedback_edge_v2');
  try {
    db.exec('DROP TABLE IF EXISTS plugin_feedback_edge_v2');
    db.exec(`CREATE TABLE plugin_feedback_edge_v2 (${EDGE_COLUMNS})`);
    // kind='move' 属于已整体删除的 Relocation（插件现在只认三类派生），无法表达。
    db.exec(`
      INSERT INTO plugin_feedback_edge_v2
        (id, kind, parent_key, parent_seq, child_key, child_seq, round, state, created_at)
      SELECT id, kind, parent_key, parent_seq, child_key, child_seq, round, state, created_at
        FROM plugin_feedback_edge
       WHERE kind IN ('reopen', 'comment', 'fork')
    `);
    const total = Number(db.get(`SELECT count(*) AS n FROM plugin_feedback_edge`)?.n ?? 0);
    const kept = Number(db.get(`SELECT count(*) AS n FROM plugin_feedback_edge_v2`)?.n ?? 0);
    if (kept < total) {
      console.warn(
        `[plugin:feedback] v2 迁移丢弃 ${total - kept} 条 kind 不属于 reopen/comment/fork 的旧边（move 已无承载）`,
      );
    }
    db.exec('DROP TABLE plugin_feedback_edge');
    db.exec('ALTER TABLE plugin_feedback_edge_v2 RENAME TO plugin_feedback_edge');
    db.exec(EDGE_INDEXES);
    db.exec('RELEASE feedback_edge_v2');
  } catch (e) {
    db.exec('ROLLBACK TO feedback_edge_v2');
    db.exec('RELEASE feedback_edge_v2');
    throw e;
  }
}

/** 派生过程需要的写能力（基类只用这三个）。 */
export interface EdgeStore {
  insertIntent(edge: Omit<EdgeRow, 'id' | 'child' | 'state'>): number;
  bindChild(id: number, child: TaskRef): void;
  settle(id: number, state: 'done' | 'failed'): void;
}

/** 边表访问器：派生用写方法，页面用查询方法。 */
export interface FeedbackEdges extends EdgeStore {
  /**
   * 历史事实导入（迁移快照专用）：整条边直接落 done，不走 pending 状态机。
   * 幂等（撞一父约束时忽略），因为 migrateLegacy 可能因激活失败重跑。
   */
  restore(edge: { kind: DerivationKind; parent: TaskRef; child: TaskRef; round: number; createdAt: number }): void;
  childrenOf(parent: TaskRef): EdgeRow[];
  /** 祖先路径（从近到远；一父约束保证是一条线）。 */
  ancestorsOf(ref: TaskRef, maxDepth?: number): EdgeRow[];
  /** 整棵子树（广度优先，深度上限防环）。 */
  subtreeOf(ref: TaskRef, maxDepth?: number): EdgeRow[];
  findEdge(parent: TaskRef, child: TaskRef, kind: DerivationKind): EdgeRow | null;
}

function rowOf(raw: Record<string, unknown>): EdgeRow {
  return {
    id: Number(raw.id),
    kind: String(raw.kind) as DerivationKind,
    parent: { topicKey: String(raw.parent_key), seq: Number(raw.parent_seq) },
    child:
      raw.child_key == null || raw.child_seq == null
        ? null
        : { topicKey: String(raw.child_key), seq: Number(raw.child_seq) },
    round: Number(raw.round) || 1,
    state: String(raw.state) as EdgeRow['state'],
    createdAt: Number(raw.created_at) || 0,
  };
}

/** 绑定宿主给的连接（同一连接、非独立库；事务由宿主 single-writer 包住）。 */
export function feedbackEdges(db: PluginDb): FeedbackEdges {
  return {
    insertIntent(edge) {
      const res = db.run(
        `INSERT INTO plugin_feedback_edge
           (kind, parent_key, parent_seq, round, state, created_at)
         VALUES (:kind, :pk, :ps, :round, 'pending', :at)`,
        {
          kind: edge.kind,
          pk: edge.parent.topicKey,
          ps: edge.parent.seq,
          round: edge.round,
          at: edge.createdAt,
        },
      );
      return Number(res?.lastInsertRowid ?? 0);
    },

    bindChild(id, child) {
      db.run(
        `UPDATE plugin_feedback_edge
            SET child_key = :ck, child_seq = :cs
          WHERE id = :id AND state = 'pending'`,
        { ck: child.topicKey, cs: child.seq, id },
      );
    },

    settle(id, state) {
      db.run(`UPDATE plugin_feedback_edge SET state = :s WHERE id = :id AND state = 'pending'`, {
        s: state,
        id,
      });
    },

    restore(edge) {
      db.run(
        `INSERT INTO plugin_feedback_edge
           (kind, parent_key, parent_seq, child_key, child_seq, round, state, created_at)
         VALUES (:kind, :pk, :ps, :ck, :cs, :round, 'done', :at)
         ON CONFLICT DO NOTHING`,
        {
          kind: edge.kind,
          pk: edge.parent.topicKey,
          ps: edge.parent.seq,
          ck: edge.child.topicKey,
          cs: edge.child.seq,
          round: edge.round,
          at: edge.createdAt,
        },
      );
    },

    childrenOf(parent) {
      const rows = db.all(
        `SELECT * FROM plugin_feedback_edge
          WHERE parent_key = :k AND parent_seq = :s
            AND state = 'done'
          ORDER BY created_at ASC, id ASC`,
        { k: parent.topicKey, s: parent.seq },
      );
      return (rows || []).map(rowOf);
    },

    ancestorsOf(ref, maxDepth = 64) {
      const rows = db.all(
        `WITH RECURSIVE up(child_key, child_seq, parent_key, parent_seq, kind, round, depth) AS (
            SELECT child_key, child_seq, parent_key, parent_seq, kind, round, 1
              FROM plugin_feedback_edge
             WHERE child_key = :k AND child_seq = :s AND state = 'done'
            UNION ALL
            SELECT e.child_key, e.child_seq, e.parent_key, e.parent_seq, e.kind, e.round, up.depth + 1
              FROM plugin_feedback_edge e
              JOIN up ON e.child_key = up.parent_key AND e.child_seq = up.parent_seq
             WHERE up.depth < :max AND e.state = 'done'
         )
         SELECT * FROM up ORDER BY depth ASC`,
        { k: ref.topicKey, s: ref.seq, max: maxDepth },
      );
      return (rows || []).map((r: Record<string, unknown>) =>
        rowOf({
          id: 0,
          kind: r.kind,
          parent_key: r.parent_key,
          parent_seq: r.parent_seq,
          child_key: r.child_key,
          child_seq: r.child_seq,
          round: r.round,
          state: 'done',
          created_at: 0,
        }),
      );
    },

    subtreeOf(ref, maxDepth = 64) {
      const rows = db.all(
        `WITH RECURSIVE down(id, kind, parent_key, parent_seq, child_key, child_seq, round, created_at, depth) AS (
            SELECT id, kind, parent_key, parent_seq, child_key, child_seq, round, created_at, 1
              FROM plugin_feedback_edge
             WHERE parent_key = :k AND parent_seq = :s AND state = 'done'
            UNION ALL
            SELECT e.id, e.kind, e.parent_key, e.parent_seq, e.child_key, e.child_seq,
                   e.round, e.created_at, down.depth + 1
              FROM plugin_feedback_edge e
              JOIN down ON e.parent_key = down.child_key AND e.parent_seq = down.child_seq
             WHERE down.depth < :max AND e.state = 'done'
         )
         SELECT * FROM down ORDER BY depth ASC, created_at ASC`,
        { k: ref.topicKey, s: ref.seq, max: maxDepth },
      );
      return (rows || []).map((r: Record<string, unknown>) =>
        rowOf({
          id: Number(r.id),
          kind: r.kind,
          parent_key: r.parent_key,
          parent_seq: r.parent_seq,
          child_key: r.child_key,
          child_seq: r.child_seq,
          round: r.round,
          state: 'done',
          created_at: r.created_at,
        }),
      );
    },

    findEdge(parent, child, kind) {
      const raw = db.get(
        `SELECT * FROM plugin_feedback_edge
          WHERE parent_key = :pk AND parent_seq = :ps
            AND child_key = :ck AND child_seq = :cs AND kind = :kind
          LIMIT 1`,
        { pk: parent.topicKey, ps: parent.seq, ck: child.topicKey, cs: child.seq, kind },
      );
      return raw ? rowOf(raw) : null;
    },
  };
}
