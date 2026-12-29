// 近期活跃视图的行序：按任务优先级排主题行——待领取 → 已领取 → 已完成 → 已取消 / 草稿。
// 行内取最高优先级的那条任务，同档任务号大的在前（与任务列表「新的在上」一致）；
// 没有可见任务的行沉底并保持 buildTree 原有相对序。
import { isGroupTask } from '../../modules/board/board-view.js';
import type { LocalTask } from '../../types.js';
import type { SideRow } from './model.js';

const STATUS_RANK: Record<string, number> = {
  pending: 0,
  claimed: 1,
  done: 2,
  cancelled: 3,
  plan: 4,
};
const MIGRATED_RANK = 5;
const UNKNOWN_RANK = 6;
const NO_TASK_RANK = 99;

function taskRank(t: LocalTask): number {
  if (t.migratedTo) return MIGRATED_RANK;
  return STATUS_RANK[String(t.status || '')] ?? UNKNOWN_RANK;
}

/** 与侧栏展开子行同口径取任务：仓库行剔组任务，已删除不进。 */
function rowTasks(row: SideRow): LocalTask[] {
  const raw = row.type === 'board'
    ? row.tasks || []
    : (row.topics || []).flatMap((t) => t.tasks || []);
  return raw.filter((t) => !!t && !t.deletedAt && (row.type === 'board' || !isGroupTask(t)));
}

function priorityOf(row: SideRow): [number, number] {
  let rank = NO_TASK_RANK;
  let id = 0;
  for (const t of rowTasks(row)) {
    const r = taskRank(t);
    const n = Number(t.id) || 0;
    if (r < rank || (r === rank && n > id)) {
      rank = r;
      id = n;
    }
  }
  return [rank, id];
}

export function sortRecentRows(rows: readonly SideRow[]): SideRow[] {
  return rows
    .map((row, i) => ({ row, i, p: priorityOf(row) }))
    .sort((a, b) => a.p[0] - b.p[0] || b.p[1] - a.p[1] || a.i - b.i)
    .map((x) => x.row);
}
