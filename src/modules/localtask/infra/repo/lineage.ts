// 任务谱系仓储：task_lineage 是「谁派生谁」的唯一结构来源。
//
// 表里只有结构：child_id（主键 = 一父约束）/ parent_id / created_at。
// 为什么派生、第几轮、成功没有 —— 全是插件自己的词汇，宿主不存也不解释。
//
// 两个必须记住的语义：
//   · 方向恒为 新(child) → 旧(parent)，反查子任务走 ix_task_lineage_parent；
//   · parent_id IS NULL 表示「父任务已被 purge（硬删）」，不是「没有父」。
//     判断「有没有来源」一律用 EXISTS，不要判 parent_id IS NOT NULL。
//
// 读形状：treeOf 一次拿祖先路径 + 后代子树（递归 CTE，深度上限防环）。
// 列表页的「这条派生了几个」用 childCountOf（走 ix_task_lineage_parent）。
import { db, txw } from './open.js';
import { badInput, notFound } from '../../../../core/errors.js';
import type { DbApi } from '../../../../core/db/driver.js';

/** 来源边（parentId 为 null = 父任务已被硬删）。 */
export interface LineageEdge {
  childId: number;
  parentId: number | null;
  atMs: number;
}

/** 直接子任务（内部 id + 队列内编号 + 创建时刻）。 */
export interface ChildNode {
  id: number;
  seq: number;
  atMs: number;
}

/** 谱系节点（depth 相对当前任务：祖先为正序第 n 代，后代同为第 n 代）。 */
export interface LineageNode {
  id: number;
  seq: number;
  depth: number;
}

/** treeOf 的出站形状。 */
export interface TaskTree {
  ancestors: LineageNode[];
  descendants: LineageNode[];
}

function taskExists(conn: DbApi, id: number): boolean {
  return !!conn.get('SELECT id FROM tasks WHERE id = :id', { id });
}

/**
 * 加一条来源边（child 由 parent 派生）。
 * 调用方负责把它放进自己那个「新建任务 + 写来源」的事务里。
 *
 * @throws 业务口径错误（自派生 / 来源不存在 / 已有来源）—— 主键与 FK 会兜底，这里先给可读报错
 */
export function appendLineage(childId: number, parentId: number, atMs = Date.now()): boolean {
  return txw((conn) => {
    const child = Number(childId);
    const parent = Number(parentId);
    if (!Number.isFinite(child) || !Number.isFinite(parent) || child <= 0 || parent <= 0) {
      throw badInput(`来源边两端必须是任务主键，收到 ${JSON.stringify({ childId, parentId })}`);
    }
    if (child === parent) {
      throw badInput('不能从自己派生（child = parent）');
    }
    if (!taskExists(conn, parent)) {
      throw notFound(`来源任务不存在（tasks.id=${parent}）`);
    }
    if (conn.get('SELECT child_id FROM task_lineage WHERE child_id = :id', { id: child })) {
      throw badInput(`任务已有一个来源（tasks.id=${child}，一父约束）`);
    }
    conn.run(
      `INSERT INTO task_lineage (child_id, parent_id, created_at) VALUES (:c, :p, :at)`,
      { c: child, p: parent, at: atMs }
    );
    return true;
  });
}

/** 这个任务有没有来源（是否派生过）。父已被 purge 也算「有过来源」。 */
export function hasParent(taskId: number): boolean {
  return !!db().get('SELECT child_id FROM task_lineage WHERE child_id = :id', { id: taskId });
}

/** 来源边；没有来源返回 null。parentId 为 null 表示父任务已被硬删。 */
export function parentOf(taskId: number): LineageEdge | null {
  const row = db().get(
    'SELECT child_id AS childId, parent_id AS parentId, created_at AS atMs FROM task_lineage WHERE child_id = :id',
    { id: taskId }
  );
  if (!row) return null;
  return {
    childId: Number(row.childId),
    parentId: row.parentId == null ? null : Number(row.parentId),
    atMs: Number(row.atMs) || 0,
  };
}

/** 子任务数（列表页「这条派生了几个」）。 */
export function childCountOf(taskId: number): number {
  const row = db().get('SELECT count(*) AS c FROM task_lineage WHERE parent_id = :id', { id: taskId });
  return Number((row && row.c) || 0);
}

/** 直接子任务，按创建序。 */
export function childrenOf(taskId: number): ChildNode[] {
  return db()
    .all(
      `SELECT l.child_id AS id, l.created_at AS atMs, t.seq
         FROM task_lineage l JOIN tasks t ON t.id = l.child_id
        WHERE l.parent_id = :id ORDER BY l.created_at, t.seq`,
      { id: taskId }
    )
    .map((r) => ({ id: Number(r.id), seq: Number(r.seq), atMs: Number(r.atMs) || 0 }) as ChildNode);
}

/**
 * 整条谱系：一次递归查询拿祖先（到根），一次拿全部后代。
 * 每节点带 depth（相对自己，祖先从 1 = 直接父开始）。
 *
 * 只依赖结构与 seq，不认识任何派生类型。递归里挡回环 + 限深：
 * 一父约束保证不了无环（手工 / 迁移脏数据可以造出 A→B→A）。
 * parent_id 为 NULL 时向上一跳自然中断（父已被 purge）。
 */
export function treeOf(taskId: number): TaskTree {
  const conn = db();
  const id = Number(taskId);
  const ancestors = conn
    .all(
      `WITH RECURSIVE up(id, depth) AS (
         SELECT parent_id, 1 FROM task_lineage
          WHERE child_id = :id AND parent_id IS NOT NULL AND parent_id <> :id
         UNION ALL
         SELECT l.parent_id, up.depth + 1
           FROM task_lineage l JOIN up ON l.child_id = up.id
          WHERE l.parent_id IS NOT NULL AND l.parent_id <> :id AND up.depth < 64
       )
       SELECT up.id, up.depth, t.seq
         FROM up JOIN tasks t ON t.id = up.id
        ORDER BY up.depth`,
      { id }
    )
    .map((r) => ({ id: Number(r.id), seq: Number(r.seq), depth: Number(r.depth) }) as LineageNode);
  const descendants = conn
    .all(
      `WITH RECURSIVE down(id, depth) AS (
         SELECT child_id, 1 FROM task_lineage WHERE parent_id = :id
         UNION ALL
         SELECT l.child_id, down.depth + 1
           FROM task_lineage l JOIN down ON l.parent_id = down.id
          WHERE l.child_id <> :id AND down.depth < 64
       )
       SELECT down.id, down.depth, t.seq
         FROM down JOIN tasks t ON t.id = down.id
        ORDER BY down.depth, t.seq`,
      { id }
    )
    .map((r) => ({ id: Number(r.id), seq: Number(r.seq), depth: Number(r.depth) }) as LineageNode);
  return { ancestors, descendants };
}

/**
 * 搬家：把 oldId 的来源与子树整体迁到 newId。
 *
 * `relocateTask` 是「新建任务 + 软删旧任务」，旧 id 还在库里但已不可见。
 * 不做这三步的话，被搬的任务在新地址没有来源行（自己脱离父），而它的子任务
 * 仍指向旧 id —— 子树会指向一条软删任务。
 *
 * 顺序：先搬子项（按旧 id 匹配），再删旧行，最后认父。
 */
export function rewireLineage(oldId: number, newId: number, atMs = Date.now()): void {
  txw((conn) => {
    const old = Number(oldId);
    const next = Number(newId);
    const self = conn.get('SELECT parent_id AS pid FROM task_lineage WHERE child_id = :id', { id: old });
    conn.run('UPDATE task_lineage SET parent_id = :next WHERE parent_id = :old', { next, old });
    conn.run('DELETE FROM task_lineage WHERE child_id = :id', { id: old });
    const parentId = self && self.pid != null ? Number(self.pid) : null;
    if (parentId && parentId > 0 && parentId !== next) {
      conn.run(
        `INSERT INTO task_lineage (child_id, parent_id, created_at) VALUES (:c, :p, :at)
         ON CONFLICT(child_id) DO NOTHING`,
        { c: next, p: parentId, at: atMs }
      );
    }
  });
}
