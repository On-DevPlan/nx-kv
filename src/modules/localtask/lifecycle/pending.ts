// 跨主题的「待领取」查询：一条 SQL 取 pending 行，ready 交给现成判定（不重写图算法）。
//
// 口径全部复用既有实现，所以与 `localtask tasks` / `localtask list` 的 ready 必然一致：
//   · 软删 / 迁出墓碑 / 归档残留不算（repo/pending.js 的 WHERE）；
//   · ready = isReadyToClaim(本行, 同主题活任务行, { resolveForeign }) —— 与 topicView 同一个内核；
//   · 依赖图按主题整张取（闸门按队列位置挡人，只看 pending 行算不准），但不拉正文。
import { isReadyToClaim } from '../../../core/workflow/readiness.js';
import { roundOfReopenCount } from '../../../core/db/task-round.js';
import { taskHeadingOf } from '../../../shared/task-title.js';
import { normalizeCwd } from '../paths.js';
import { pending as pendingRepo } from '../infra/repo/index.js';
import { foreignResolver } from './task-view.js';
import type { TaskObject } from '../infra/repo/rows.js';

/** listPendingTasks 的入参（CLI / HTTP 共用）。 */
export interface ListPendingTasksInput {
  /** 只看一个主题：按工作目录定位（与其它命令的 --cwd 同一套 key 派生）。 */
  cwd?: string;
  /** 只取前 N 条（按输出顺序）；缺省 = 全部。 */
  limit?: number | null;
}

/** 一条待领取任务（列表字段，不含正文）。 */
export interface PendingTaskItem {
  /** 主题名 */
  topic: string;
  /** 主题键（board/xxx、group/xxx 或 cwd 派生的 16 位 key） */
  topicKey: string;
  /** 主题绑定的工作目录；全局共享池为空串 */
  cwd: string;
  /** 主题没有绑定目录（全局共享池）——调度方据此决定往哪派 */
  global: boolean;
  /** 任务编号（主题内 seq） */
  id: number;
  /** 全局行主键（nxkv://task/<rowId> 用） */
  rowId: number;
  title: string;
  round: number;
  /** 现在能不能领（依赖 / 闸门未满足则为 false） */
  ready: boolean;
  createdAt: string;
}

export interface PendingTasksResult {
  /** 命中的待领取总数（未截断） */
  total: number;
  tasks: PendingTaskItem[];
}

/**
 * 全部主题的待领取任务。主题之间按主题名排序（同名按 key），主题内按队列顺序。
 * `--cwd` 指向的主题不存在时返回空清单（查询的是任务，不是主题）。
 */
export function listPendingTasks({ cwd: rawCwd, limit = null }: ListPendingTasksInput = {}): PendingTasksResult {
  const cwd = String(rawCwd ?? '').trim();
  const key = cwd ? normalizeCwd(cwd).key : '';
  const rows = pendingRepo.listPendingTaskRows({ key, limit });
  const first = rows[0];
  if (!first) return { total: 0, tasks: [] };

  // 依赖图按主题整张取（一次查询），与 limit 无关 —— 截断不能改变 ready 的结论。
  const graph = new Map<number, TaskObject[]>();
  for (const x of pendingRepo.listAliveTaskRowsByTopics([...new Set(rows.map((r) => r.topicId))])) {
    const list = graph.get(x.topicId) || [];
    list.push(x.task);
    graph.set(x.topicId, list);
  }
  const readyOpts = { resolveForeign: foreignResolver() };

  return {
    total: first.totalCount,
    tasks: rows.map((r) => ({
      topic: r.topicName,
      topicKey: r.topicKey,
      cwd: r.cwd,
      global: !r.cwd,
      id: r.task.id,
      rowId: Number(r.task.rowId) || 0,
      title: taskHeadingOf(r.task.text),
      round: roundOfReopenCount(r.task.reopenCount),
      ready: isReadyToClaim(r.task, graph.get(r.topicId) || [], readyOpts),
      createdAt: r.task.createdAt,
    })),
  };
}
