// 待领取任务的跨主题查询：一条 SQL join 任务与主题；外加 ready 判定要用的同主题依赖图。
//
// 为什么图要单独一条：闸门按**队列位置**挡人、本地依赖指向同主题任意一条，所以 ready 必须
// 看整张图；但图只要状态列、不拉正文 —— 「每个主题都挂全部任务正文」正是 listTasks 慢的地方。
// 队列顺序不在 tasks 表里（seq 是不可变编号），顺序在 topics.ext.ext_task_order：
// ORDER BY 用 json_each 取该编号在单子里的位置，没进单子的按 seq 补尾（与 assembleTopic 同口径）。
import { db } from './open.js';
import { rowToTask, type TaskObject } from './rows.js';
import type { DbApi } from '../../../../core/db/driver.js';

/** seq 在 topics.ext.ext_task_order 里的位置；不在单子里 → NULL（排到队尾）。 */
const ORDER_INDEX = `(SELECT min(je.key) FROM json_each(tp.ext, '$.ext_task_order') je WHERE je.value = t.seq)`;

/** 迁出墓碑（ext_migrated_to 非空）不算待领取 —— 与 shared/task-status 的 isPending 同口径。 */
const NOT_MIGRATED = `COALESCE(json_extract(t.ext, '$.ext_migrated_to'), '') = ''`;

/** 归档残留（ext_archived_at 非空）不算 —— 与 localtask tasks 的清单口径一致。 */
const NOT_ARCHIVED = `COALESCE(json_extract(t.ext, '$.ext_archived_at'), '') = ''`;

/** 本地依赖的 seq 数组（同主题）；跨队列依赖在 ext 里，由 rowToTask 合并成 blockBy。 */
const DEPS_LOCAL = `(SELECT json_group_array(depSeq) FROM (
        SELECT d.seq AS depSeq
          FROM task_deps td
          JOIN tasks d ON d.id = td.dep_id AND d.repo_topic_id = t.repo_topic_id
         WHERE td.task_id = t.id
         ORDER BY d.seq))`;

/** json_group_array 的出参（JSON 文本）→ rowToTask 认的数组。 */
function depsOf(raw: unknown): number[] {
  const v = JSON.parse(String(raw || '[]'));
  return Array.isArray(v) ? v.map(Number) : [];
}

/** 一条待领取任务 + 它所在的主题（topicId 给依赖图用，其余是输出字段）。 */
export interface PendingTaskRow {
  topicId: number;
  topicKey: string;
  topicName: string;
  cwd: string;
  /** 截断前的总条数（窗口函数带出；结果为空时没有这一格）。 */
  totalCount: number;
  task: TaskObject;
}

export interface ListPendingTaskRowsInput {
  /** 只看一个主题（topics.key）；空 = 全部主题。 */
  key?: string;
  /** 只取前 N 条（按输出顺序）；null = 全部。 */
  limit?: number | null;
}

/**
 * 全部主题的 pending 任务（不含软删、不含软删主题下的、不含迁出墓碑）。
 * 主题之间按名称排序（同名按 key 兜底），主题内按队列顺序。
 */
export function listPendingTaskRows(
  { key = '', limit = null }: ListPendingTaskRowsInput = {},
  conn: DbApi = db(),
): PendingTaskRow[] {
  const where = [
    `t.status = 'pending'`,
    `t.deleted_at IS NULL`,
    `tp.deleted_at IS NULL`,
    NOT_MIGRATED,
    NOT_ARCHIVED,
  ];
  // 驱动按名字绑参，多给一个键会直接报错 → 只放这条 SQL 真正用到的。
  const params: Record<string, unknown> = {};
  if (key) {
    where.push('tp.key = :key');
    params.key = key;
  }
  if (limit != null) params.limit = limit;

  const rows = conn.all(
    `SELECT t.id, t.seq, t.status, t.body, t.ext, t.round,
            t.blocks_following AS blocksFollowing,
            t.done_at AS doneAtMs, t.deleted_at AS deletedAtMs, t.created_at AS createdAtMs,
            tp.id AS topicId, tp.key AS topicKey, tp.name AS topicName, tp.cwd AS topicCwd,
            ${DEPS_LOCAL} AS depsLocal,
            count(*) OVER () AS totalCount
       FROM tasks t
       JOIN topics tp ON tp.id = t.repo_topic_id
      WHERE ${where.join(' AND ')}
      ORDER BY tp.name, tp.key, COALESCE(${ORDER_INDEX}, 1000000000 + t.seq), t.seq
      ${limit != null ? 'LIMIT :limit' : ''}`,
    params,
  );
  return rows.map((r) => ({
    topicId: Number(r.topicId),
    topicKey: String(r.topicKey || ''),
    topicName: String(r.topicName || ''),
    cwd: String(r.topicCwd || ''),
    totalCount: Number(r.totalCount) || 0,
    task: rowToTask({ ...r, depsLocal: depsOf(r.depsLocal) }),
  }));
}

/** 正在跑（claimed）的行上限：够看清「谁在跑」，又不至于把陈年残留全拖出来。 */
export const CLAIMED_ROWS_MAX = 20;

/**
 * 全部主题里**正在跑**（claimed）的任务：给 `localtask pending` 补一段「别忘 done」。
 *
 * 与 pending 同一套排除口径（软删 / 迁出 / 归档），按领取时间倒序——
 * 最久没回执的排最后，最近领的最先看到。
 */
export function listClaimedTaskRows(
  { key = '', limit = CLAIMED_ROWS_MAX }: { key?: string; limit?: number | null } = {},
  conn: DbApi = db(),
): PendingTaskRow[] {
  const where = [
    `t.status = 'claimed'`,
    `t.deleted_at IS NULL`,
    `tp.deleted_at IS NULL`,
    NOT_MIGRATED,
    NOT_ARCHIVED,
  ];
  const params: Record<string, unknown> = {};
  if (key) {
    where.push('tp.key = :key');
    params.key = key;
  }
  if (limit != null) params.limit = limit;

  const rows = conn.all(
    `SELECT t.id, t.seq, t.status, t.body, t.ext, t.round,
            t.blocks_following AS blocksFollowing,
            t.claimed_at AS claimedAtMs, t.done_at AS doneAtMs, t.deleted_at AS deletedAtMs,
            t.created_at AS createdAtMs,
            tp.id AS topicId, tp.key AS topicKey, tp.name AS topicName, tp.cwd AS topicCwd,
            ${DEPS_LOCAL} AS depsLocal,
            count(*) OVER () AS totalCount
       FROM tasks t
       JOIN topics tp ON tp.id = t.repo_topic_id
      WHERE ${where.join(' AND ')}
      ORDER BY t.claimed_at DESC, t.seq DESC
      ${limit != null ? 'LIMIT :limit' : ''}`,
    params,
  );
  return rows.map((r) => ({
    topicId: Number(r.topicId),
    topicKey: String(r.topicKey || ''),
    topicName: String(r.topicName || ''),
    cwd: String(r.topicCwd || ''),
    totalCount: Number(r.totalCount) || 0,
    task: rowToTask({ ...r, depsLocal: depsOf(r.depsLocal) }),
  }));
}

/**
 * 这些主题的**活任务行**（不含正文），按队列顺序 —— isReadyToClaim 的 all 入参。
 * 顺序必须与 assembleTopic 一致：闸门挡的是「排在它后面」的任务。
 */
export function listAliveTaskRowsByTopics(
  topicIds: number[],
  conn: DbApi = db(),
): Array<{ topicId: number; task: TaskObject }> {
  if (!topicIds.length) return [];
  const rows = conn.all(
    `SELECT t.id, t.seq, t.status, t.ext, t.round,
            t.blocks_following AS blocksFollowing,
            t.done_at AS doneAtMs, t.deleted_at AS deletedAtMs, t.created_at AS createdAtMs,
            t.repo_topic_id AS topicId,
            ${DEPS_LOCAL} AS depsLocal
       FROM tasks t
       JOIN topics tp ON tp.id = t.repo_topic_id
      WHERE t.repo_topic_id IN (SELECT value FROM json_each(:topicIds))
        AND t.deleted_at IS NULL
        AND ${NOT_MIGRATED}
      ORDER BY t.repo_topic_id, COALESCE(${ORDER_INDEX}, 1000000000 + t.seq), t.seq`,
    { topicIds: JSON.stringify(topicIds) },
  );
  return rows.map((r) => ({ topicId: Number(r.topicId), task: rowToTask({ ...r, depsLocal: depsOf(r.depsLocal) }) }));
}
