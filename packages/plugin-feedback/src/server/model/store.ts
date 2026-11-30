// 边表：插件自己的存储，宿主不读、不写、不知道。
//
// 一条边 = 「child 由 parent 派生而来」的一条指针（child → parent，方向固定）。
// 树不是另建的一张表，而是这棵边表的闭包视图：
//   · 一父约束（ux_feedback_edge_child）= 每个 child 至多一个 parent → 结构上就是树；
//   · 祖先路径 / 子树靠递归查询现算，不冗余存 root，不建节点表。
//
// 节点内容（标题 / 状态 / 正文 / 划选原文）一律**不缓存**——它们已经由 compose()
// 落进子任务正文，边表再存一份就是第二真相，渲染时经宿主只读接口现取。
// 这是宿主 task_links.note（「派生一句话」调试串）时代留下的教训：那一列没人读、
// 却和正文长期不一致。边表只回答一个问题：**谁由谁派生**。

import type { PluginDb } from '@nx-kv/plugin-sdk';
import type { EdgeStore } from './derivation.js';
import type { DerivationKind, EdgeRow, TaskRef } from './refs.js';

/** 表结构目标版本（宿主记在 plugin_storage_migrations）。 */
export const FEEDBACK_SCHEMA_VERSION = 1;

/**
 * 建表 / 升级。宿主在插件激活时调用（deriveStorage 钩子），fromVersion 是上次落账的版本。
 * 幂等：所有 DDL 都带 IF NOT EXISTS，重复执行无副作用。
 */
export function migrate(db: PluginDb, fromVersion: number): number {
  if (fromVersion < 1) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS plugin_feedback_edge (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        kind        TEXT    NOT NULL CHECK (kind IN ('reopen','comment','fork')),
        parent_key  TEXT    NOT NULL,
        parent_seq  INTEGER NOT NULL,
        child_key   TEXT,
        child_seq   INTEGER,
        round       INTEGER NOT NULL DEFAULT 1,
        state       TEXT    NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','done','failed')),
        created_at  INTEGER NOT NULL
      )
    `);
    // 一父约束：只对已回填 child 的行生效（pending 意图行的 child 为空）。
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS ux_feedback_edge_child
        ON plugin_feedback_edge (child_key, child_seq)
        WHERE child_key IS NOT NULL
    `);
    // 反查子节点（树向下展开）。
    db.exec(`
      CREATE INDEX IF NOT EXISTS ix_feedback_edge_parent
        ON plugin_feedback_edge (parent_key, parent_seq)
    `);
  }
  return FEEDBACK_SCHEMA_VERSION;
}

/** 行 → EdgeRow（列名与类型名的唯一映射点）。 */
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

/** 边表访问器：Derivation 用 insert/bind/settle；页面用 childrenOf / subtreeOf。 */
export interface FeedbackEdges extends EdgeStore {
  /** 直接子节点（只有 done 且进树的边）。 */
  childrenOf(parent: TaskRef): EdgeRow[];
  /** 向上找祖先路径（从近到远；一父约束保证是一条线）。 */
  ancestorsOf(ref: TaskRef, maxDepth?: number): EdgeRow[];
  /** 向下展开整棵子树（广度优先，深度上限防环）。 */
  subtreeOf(ref: TaskRef, maxDepth?: number): EdgeRow[];
  /** 某条边是否已存在（幂等去重：同 parent+child+kind）。 */
  findEdge(parent: TaskRef, child: TaskRef, kind: DerivationKind): EdgeRow | null;
}

/**
 * 绑定到宿主给的 db 连接。
 * 注意：这是**宿主进程内的同一个连接**（不是独立库），事务由宿主 single-writer 包住。
 */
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
