// 组合 localtask 主题与独立 timegoal 的显示模型。
//
// 只为视图准备一行一个目录；存储仍各自独立，顺序沿用 localtask（#190 起没有全局池行）。
// 本文件是**纯前端视图模型**，没有任何后端消费方。

// 任务状态词表与谓词：前后端共用同一份实现（src/shared/task-status.js）。
import { isPending, isClaimed } from '../../../../shared/task-status.js';
import type { BoardRow, LocalTask, LocalTopic } from '../../types.js';


/** 时间目标（/api/timegoals 的行；合并目录行时只读 key/cwd/name）。 */
export interface DirectoryGoal {
  key: string;
  cwd?: string;
  name?: string;
  [k: string]: any;
}

/** 合并后的目录行（localTask 主题 + 可选 timegoal；侧栏/看板共用）。 */
export interface DirectoryRow {
  key: string;
  cwd: string;
  name: string;
  topic: LocalTopic | null;
  goal: DirectoryGoal | null;
  placeholder?: boolean;
  [k: string]: any;
}

/** splitQueueTasks 的六个桶（与任务状态词表一一对应）。 */
export interface QueueBuckets {
  pending: LocalTask[];
  claimed: LocalTask[];
  done: LocalTask[];
  cancelled: LocalTask[];
  deleted: LocalTask[];
  migrated: LocalTask[];
}

/** findGroupTask 的命中面（找不到的字段为 null）。 */
export interface GroupTaskHit {
  board: BoardRow | null;
  topic: LocalTopic | null;
  taskRow: LocalTask | null;
}


/**
 * 把一个主题的任务拆成三段：待领取 / 已领取 / 已删除。
 *
 * ⚠️ **软删除的任务必须从待领取与已领取里排除**。
 * 服务端派发本来就按 `!deletedAt` 过滤（不会把删掉的任务发给 agent），
 * 所以**只有面板这一层是错的**，两边口径必须一致。
 *
 * 已领取是**倒序**（新的在上面），待领取是**正序**（= 领取优先级，数组原序）。
 */
export function splitQueueTasks(tasks: LocalTask[] = []): QueueBuckets {
  const list = Array.isArray(tasks) ? tasks : [];
  return {
    // 四桶与任务状态词表一一对应（src/shared/task-status.js）：
    // pending 待领取 / claimed 已领取（在干）/ done 已完成 / cancelled 已取消（终态留档）
    pending: list.filter((t) => t.status === 'pending' && !t.deletedAt && !t.migratedTo),
    claimed: list.filter((t) => t.status === 'claimed' && !t.deletedAt).slice().reverse(),
    done: list.filter((t) => t.status === 'done' && !t.deletedAt).slice().reverse(),
    cancelled: list.filter((t) => t.status === 'cancelled' && !t.deletedAt).slice().reverse(),
    deleted: list.filter((t) => !!t.deletedAt).slice().reverse(),
    // 迁出记录（tombstone）：原条目留在队列里但已不算待领取，看板渲染成
    // 虚线灰卡「已迁移 → …」，可跳转/移除/撤销。保持队列原序（正序）。
    migrated: list.filter((t) => !!t.migratedTo && !t.deletedAt),
  };
}

/**
 * 任务在**列表视图**里的排序：未完成（待领取）优先，其余按桶依次下沉。
 *
 * 队列数组是**追加序**（谁先提交谁在前），一条新任务会被几十条历史埋在下面，
 * 所以**显示序**与**队列序**分开：显示时把待领取提到最前，其余沉到后面。
 *
 * 桶内顺序沿用 splitQueueTasks 的口径：
 *   - 待领取：队列原序（= 领取优先级，不能乱）
 *   - 已领取：倒序（新的在上面）
 *   - 已迁出 / 已删除：迁出保原序、删除倒序（同 splitQueueTasks）
 *
 * 纯函数、无副作用（不改传入数组）。
 */
export function sortTasksForDisplay(tasks: LocalTask[] = []): LocalTask[] {
  const list = Array.isArray(tasks) ? tasks : [];
  const pending: LocalTask[] = [];
  const claimed: LocalTask[] = [];
  const done: LocalTask[] = [];
  const cancelled: LocalTask[] = [];
  const migrated: LocalTask[] = [];
  const deleted: LocalTask[] = [];
  for (const t of list) {
    if (t.deletedAt) deleted.push(t);
    else if (t.status === 'claimed') claimed.push(t);
    else if (t.status === 'done') done.push(t);
    else if (t.status === 'cancelled') cancelled.push(t);
    else if (t.migratedTo) migrated.push(t);
    else pending.push(t);
  }
  // 终态（已完成 / 已取消）沉在历史区（与迁出记录同层），删除记录垫底
  return [
    ...pending,
    ...claimed.reverse(),
    ...migrated,
    ...done.reverse(),
    ...cancelled.reverse(),
    ...deleted.reverse(),
  ];
}

// ─── 两种走向（任务 #85）─────────────────────────────────────────────
// 本产品有两种仓库归属：**项目**与**项目组**。组任务（正文 frontmatter 带 board，
// 服务端已在行上标好 boardMark）物理上落在项目队列里（领取流程按目录领），但
// **走向**属于组：项目侧的列表与计数剔除，组页按 board 归属认领。
// 判据只读行上的标注，不在这里重复解析正文。

/** 是否组任务（frontmatter.board 存在；服务端 normalizeTask 负责标注） */
export function isGroupTask(t?: LocalTask | null): boolean {
  return !!(t && t.boardMark);
}

/**
 * 服务端 isPending（shared/task-status.js）的前端同款，直接调同一份实现。
 */
export function isPendingRow(t: LocalTask): boolean {
  return isPending(t);
}

/** 项目走向视图的任务清单：组任务剔除、软删除不进（与各列表页的基底过滤同口径） */
export function projectTasks(tasks: LocalTask[] = []): LocalTask[] {
  const list = Array.isArray(tasks) ? tasks : [];
  return list.filter((t) => !t.deletedAt && !isGroupTask(t));
}

/** 项目走向的待领取数 */
export function projectPending(tasks: LocalTask[] = []): number {
  return projectTasks(tasks).filter(isPendingRow).length;
}

/** 服务端 isClaimed（shared/task-status.js）的前端同款——「正在跑」 */
export function isClaimedRow(t: LocalTask): boolean {
  return isClaimed(t);
}

/** 项目走向的进行中数（组任务剔除，与 projectPending 同口径） */
export function projectClaimed(tasks: LocalTask[] = []): number {
  return projectTasks(tasks).filter(isClaimedRow).length;
}

/**
 * 在飞任务（待领取 + 已领取）：运行中视图的列表基底。
 * 已领取在前（新的在上，正在跑的才是主角），待领取保持队列原序（= 领取优先级）。
 * **不做走向过滤**——项目/组两种口径由调用方先分好（projectTasks / boardTasks）。
 */
export function inFlightTasks(tasks: LocalTask[] = []): LocalTask[] {
  const live = (Array.isArray(tasks) ? tasks : []).filter((t) => !t.deletedAt && !t.migratedTo);
  return [...live.filter(isClaimedRow).reverse(), ...live.filter(isPendingRow)];
}

/** 组的三种身份（id / key / name 都认——面板创建写 id，手写 frontmatter 可能给 key/name） */
export function boardMatchIds(board?: BoardRow | null): string[] {
  return [board && board.id, board && board.key, board && board.name].filter(Boolean).map(String);
}

/** 任务是否指向这个组（ids 数组或 board 对象都收）；与组页「本组任务」同口径 */
export function taskInBoard(t: LocalTask | null | undefined, idsOrBoard?: string[] | BoardRow | null): boolean {
  if (!isGroupTask(t) || !t) return false;
  const ids = Array.isArray(idsOrBoard) ? idsOrBoard : boardMatchIds(idsOrBoard);
  return ids.includes(String(t.boardMark));
}

/**
 * 组路由的任务寻址（任务 #86）：组任务详情路由是 `#/group/<boardId>?task=N`，
 * route.key 是**看板 id**，不是队列 key——这条任务物理上落在哪个成员队列，
 * 要在成员队列里搜出来。
 *
 * 口径：只在组成员的队列里找（board.repos 的 key）；同一任务号在不同项目里
 * 可能撞号，所以**优先**取 boardMark 指向本组的候选，找不到再退第一个命中
 * （手工改归属导致 boardMark 缺失/漂移时仍能打开）。找到返回
 * { board, topic, taskRow }，找不到对应字段为 null。纯函数。
 */
export function findGroupTask(
  rows: LocalTopic[] = [],
  boards: BoardRow[] = [],
  groupKey?: string,
  taskId?: string | number | null,
): GroupTaskHit {
  const board = (boards || []).find(
    (b) => b && (b.id === groupKey || b.key === groupKey || b.name === groupKey)
  ) || null;
  const out: GroupTaskHit = { board, topic: null, taskRow: null };
  if (!board || taskId == null || String(taskId) === '') return out;
  // 成员 key 是**仓库 key**（/api/boards 的 repos[].key），而队列行的 r.key 是
  // owner 哈希——两个键空间！全 app 的桥都是 r.repo.key（task.jsx boardCtx、
  // 组页 items 同款）；队列行没有 repo 时退 r.key 兜底（旧数据形态）。
  const memberKeys = new Set(
    ((board.repos || []) as Array<Record<string, any>>).map((m) => m && (m.key || m.id)).filter(Boolean),
  );
  // 行侧候选：repo.key（主桥）、repo.id（成员登记只有 id 时的兜底）、r.key（旧形态）
  const rowKeyOf = (r: LocalTopic): any[] => {
    const repo = r && r.repo;
    return [repo && repo.key, repo && repo.id, r && r.key].filter(Boolean);
  };
  const ids = boardMatchIds(board);
  for (const r of rows || []) {
    if (!r) continue;
    if (memberKeys.size && !rowKeyOf(r).some((k) => memberKeys.has(k))) continue;
    const hit = (r.tasks || []).find((t) => t && !t.deletedAt && String(t.id) === String(taskId));
    if (!hit) continue;
    if (!out.topic) {
      out.topic = r;
      out.taskRow = hit;
    }
    if (ids.includes(String(hit.boardMark || ''))) {
      out.topic = r;
      out.taskRow = hit;
      break;
    }
  }
  return out;
}

export function mergeDirectoryRows(topics: LocalTopic[] = [], goals: DirectoryGoal[] = []): DirectoryRow[] {
  const rows: DirectoryRow[] = [];
  const byKey = new Map<string, DirectoryRow>();

  for (const topic of topics) {
    const goal = goals.find((item) => item.key === topic.key) || null;
    const row: DirectoryRow = {
      key: topic.key,
      cwd: topic.cwd || goal?.cwd || '',
      name: topic.name || goal?.name || topic.cwd || goal?.cwd || '（未命名）',
      topic,
      goal,
    };
    rows.push(row);
    byKey.set(row.key, row);
  }

  for (const goal of goals) {
    const existing = byKey.get(goal.key);
    if (existing) {
      existing.goal = goal;
      continue;
    }
    const row: DirectoryRow = {
      key: goal.key,
      cwd: goal.cwd || '',
      name: goal.name || goal.cwd || '（未命名）',
      topic: null,
      goal,
    };
    rows.push(row);
    byKey.set(row.key, row);
  }

  return rows;
}
