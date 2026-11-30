// 边表：树就是这张边表的闭包视图。
//   · 一父约束（ux_feedback_edge_child）= 每个 child 至多一个 parent → 结构上就是树；
//   · 祖先 / 子树靠递归查询现算，不存 root、不建节点表、不缓存标题正文。

import { ensureTable, type TableSpec } from '@nx-kv/plugin-sdk';
import type { PluginDb } from '@nx-kv/plugin-sdk';
import type { DerivationKind, EdgeRow, TaskRef } from './refs.js';

/** 表结构目标版本（宿主记在 plugin_storage_migrations，只表达语义搬迁，不守结构）。 */
export const FEEDBACK_SCHEMA_VERSION = 2;

/**
 * 边表的**唯一**结构声明：建表、改列、重建都由 ensureTable 按它落地。
 * 改这里即可，不需要再写迁移步骤——声明变了，对账就会把老库重建过来。
 */
const EDGE_TABLE: TableSpec = {
  name: 'plugin_feedback_edge',
  columns: [
    { name: 'id', type: 'INTEGER', pk: true, autoIncrement: true },
    { name: 'kind', type: 'TEXT', notNull: true, check: "kind IN ('reopen','comment','fork')" },
    { name: 'parent_key', type: 'TEXT', notNull: true },
    { name: 'parent_seq', type: 'INTEGER', notNull: true },
    { name: 'child_key', type: 'TEXT' },
    { name: 'child_seq', type: 'INTEGER' },
    { name: 'round', type: 'INTEGER', notNull: true, default: '1' },
    {
      name: 'state',
      type: 'TEXT',
      notNull: true,
      default: "'pending'",
      check: "state IN ('pending','done','failed')",
    },
    { name: 'created_at', type: 'INTEGER', notNull: true },
  ],
  indexes: [
    // 一父约束：只对已回填 child 的行生效（pending 意图行的 child 为空）。
    {
      name: 'ux_feedback_edge_child',
      columns: ['child_key', 'child_seq'],
      unique: true,
      where: 'child_key IS NOT NULL',
    },
    { name: 'ix_feedback_edge_parent', columns: ['parent_key', 'parent_seq'] },
  ],
  // kind='move' 属于已整体删除的 Relocation，进不了新 CHECK，重建时直接淘汰。
  keepWhere: "kind IN ('reopen','comment','fork')",
};

/**
 * 建表 / 升级。幂等：结构已对齐时零操作，不一致时自动重建并搬数据。
 * 不依赖 fromVersion —— 老库的实际结构才是判据，这样「改了声明忘写迁移」也不会静默。
 */
export function migrate(db: PluginDb, _fromVersion: number): number {
  const edge = ensureTable(db, EDGE_TABLE);
  if (edge.dropped.length) {
    console.warn(`[plugin:feedback] 边表重建丢弃列：${edge.dropped.join(', ')}（内容已由子任务正文承载）`);
  }
  if (edge.droppedRows) {
    console.warn(`[plugin:feedback] 边表重建丢弃 ${edge.droppedRows} 条 kind 不属 reopen/comment/fork 的旧边`);
  }
  return FEEDBACK_SCHEMA_VERSION;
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
