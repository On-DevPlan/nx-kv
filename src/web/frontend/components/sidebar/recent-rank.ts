// 近期活跃视图的行序：行内最新一条任务的时间新的在上；同时刻任务号大的在前；
// 没有可见任务的行沉底保持原序。时间口径与纳行共用 taskActiveMs（task-time.ts）。
import { isGroupTask } from '../../modules/board/board-view.js';
import { taskActiveMs } from './task-time.js';
import type { LocalTask } from '../../types.js';
import type { SideRow } from './model.js';

/** 与侧栏展开子行同口径取任务：仓库行剔组任务，已删除不进。 */
function rowTasks(row: SideRow): LocalTask[] {
  const raw = row.type === 'board'
    ? row.tasks || []
    : (row.topics || []).flatMap((t) => t.tasks || []);
  return raw.filter((t) => !!t && !t.deletedAt && (row.type === 'board' || !isGroupTask(t)));
}

/** 行内最新的那条任务：时间新的优先，同一时刻任务号大的优先。 */
function latestOf(row: SideRow): { ms: number; id: number } {
  let ms = 0;
  let id = 0;
  for (const t of rowTasks(row)) {
    const m = taskActiveMs(t);
    const n = Number(t.id) || 0;
    if (m > ms || (m === ms && n > id)) {
      ms = m;
      id = n;
    }
  }
  return { ms, id };
}

export function sortRecentRows(rows: readonly SideRow[]): SideRow[] {
  return rows
    .map((row, i) => ({ row, i, t: latestOf(row) }))
    .sort((a, b) => {
      // 没有可见任务（或任务都没有时间）的行沉底，保持原相对序
      if ((a.t.ms > 0) !== (b.t.ms > 0)) return a.t.ms > 0 ? -1 : 1;
      if (!a.t.ms) return a.i - b.i;
      return b.t.ms - a.t.ms || b.t.id - a.t.id || a.i - b.i;
    })
    .map((x) => x.row);
}
