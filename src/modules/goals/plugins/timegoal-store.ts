// timegoal 模块 service 门面——固化"持续运行 N 小时"任务的时间运算与全局提示词回显。
//
// 契约：任务级 goal 落 goals/goal_checks 表，队列级 goal 落 settings 表 tg.cwd.<topicKey>
// （队列没有 task_id 可挂）；每 cwd 一对一，set 已有则覆盖并标 replaced。
// **不可变 prompt**——写库后只读，check 永远从库原文回显（避免偏移的物理保证）。
// **纯函数时间运算**——evalTimegoal 不读时钟。**check 流水只增不改**——存当日快照。
// 与领取流程互不感知：不阻塞、不依赖面板，agent 按 `reached` 自行决定下一轮。
// 本族只 import core 与 localtask/repo/goals.js（叶子仓储，不构成环）；反向出口在 taskgoal.js。
//
// 本文件是**对外入口**：实现拆进同目录三个 *-store 文件，这里 re-export 全集，
// 只保留横跨两套作用域的 pruneExpired。
import { tx } from '../../../core/db/index.js';
import { deleteSettingRaw, listSettingsByPrefix } from '../../../core/db/settings.js';
import { nowMs } from '../../../core/db/time.js';
import { db as ltDb } from '../../localtask/infra/repo/open.js';
import * as goalsRepo from '../../localtask/infra/repo/goals.js';
import { evalTimegoal } from './timegoal-core-store.js';
import { CWD_GOAL_PREFIX, blobToGoalView } from './timegoal-cwd-store.js';
import { goalRowToGoal, goalRowToView } from './timegoal-task-store.js';

export * from './timegoal-core-store.js';
export * from './timegoal-cwd-store.js';
export * from './timegoal-task-store.js';

/**
 * 彻底删除已到点 / 已归档的时间目标（硬删，不是归档）。**只删到点的或已归档的**——还在跑的不动。
 *
 * 用途：面板「彻底清除」按钮 / 手动清理。正常的"到点回收"是**自动归档**，不需要人来点这个；
 * 保留期过后系统会自动丢掉旧日志（提示词仍留着）；本命令用于把整个目标连提示词一起清掉。
 *
 * @returns removed 是删除前的快照（供 UI 汇报）
 */
export async function pruneExpired(): Promise<{ count: number; removed: any[] }> {
  const at = nowMs();
  const removed: any[] = [];
  return tx(
    (conn) => {
      for (const { key, value } of listSettingsByPrefix(conn, CWD_GOAL_PREFIX)) {
        if (!value || typeof value !== 'object') continue;
        const view = blobToGoalView(value) as any;
        if (view.archived || evalTimegoal(view, at).reached) {
          removed.push(view);
          deleteSettingRaw(conn, key);
        }
      }
      // 任务级：到点/已归档的 goals 一并回收（与队列级同一条「彻底清除」语义）
      for (const row of goalsRepo.listGoalRows(conn)) {
        const goal = goalRowToGoal(row);
        const archived = String(row.state || '') === 'archived';
        if (archived || evalTimegoal(goal, at).reached) {
          removed.push(goalRowToView(row));
          goalsRepo.purgeGoal(conn, Number(row.id));
        }
      }
      return { count: removed.length, removed };
    },
    { db: ltDb(), mode: 'IMMEDIATE' }
  );
}
