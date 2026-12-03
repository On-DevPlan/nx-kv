// 任务状态词表：**全链路唯一权威**（库 / API / CLI / 前端 / 测试断言）。
//
// 为什么收成一个同构纯函数模块（src/shared/ 允许前端与后端同时 import）：
// 状态判断以前散在 5 处各写一份，其中最要命的一份是「排除法」——
//
//     isPending = status !== 'consumed' && status !== 'archived' && !deletedAt
//
// 排除法的语义是「**我不认识的一律当待领取**」。于是任何新状态（或迁移漏掉的一条）
// 都会立刻变成可领取任务：agent 会把一条已完成/已取消的活儿再干一遍，**而且不报错**。
// 改成**正判定**（`status === 'pending'`）以后，不认识的词一律不算待领取——
// 宁可少派一条（人看得见），也不多派一条（没人看得见）。
//
// 四个词与旧词的关系（旧词只允许出现在迁移器里，见 core/db/import-json）：
//   旧 pending        → pending
//   旧 consumed(未交付)→ claimed   ← 已领取、还没交付
//   旧 consumed(已交付)→ done      ← 交付完成（旧数据用「有 roundSummary」表示）
//   旧 archived       → done / cancelled（旧数据用「有 roundSummary」区分）
//
// 本模块**零依赖、零 Node API**：前端与后端加载同一份代码，判断不可能分叉。
// （core/ 层不得 import shared/ —— 见 eslint 分层规则；core/workflow 里保留
//  少量内联字面量并在注释里指回这里。）

/** 四个合法状态。 */
export const TASK_STATUS = Object.freeze({
  PENDING: 'pending',
  CLAIMED: 'claimed',
  DONE: 'done',
  CANCELLED: 'cancelled',
  /** #126：临时草稿态——存在库里，但绝不进队列、不被 get 领取 */
  PLAN: 'plan',
} as const);

/** 全部合法状态（顺序即面板展示顺序：待领取 → 已领取 → 已完成 → 已取消）。 */
export const TASK_STATUSES: readonly string[] = Object.freeze([
  TASK_STATUS.PENDING,
  TASK_STATUS.CLAIMED,
  TASK_STATUS.DONE,
  TASK_STATUS.CANCELLED,
  TASK_STATUS.PLAN,
]);

/** 状态的中文标签（CLI / 面板共用一份，避免两处措辞不同）。 */
export const STATUS_TAG: Record<string, string> = Object.freeze({
  pending: '待领取',
  claimed: '已领取',
  done: '已完成',
  cancelled: '已取消',
  plan: '草稿',
});

/** 状态是否合法。 */
export function isTaskStatus(v: unknown): boolean {
  return TASK_STATUSES.includes(String(v));
}

/** 状态标签；不认识的词原样返回（诊断时看得见真值，而不是被 "待领取" 盖住）。 */
export function statusTag(status: unknown): string {
  return STATUS_TAG[String(status)] || String(status ?? '');
}

// ─── 行级谓词 ─────────────────────────────────────────────────────────
//
// 入参是**任务行**（JSON 形态：status / deletedAt / migratedTo）。
// T03 换库后行字段会变成 deleted_at / migrated_to，届时只改这里一处。

/** 任务行的最小形状（shared 层不关心其余字段，用结构性子集收窄）。 */
export interface TaskRowLike {
  status?: string | null;
  deletedAt?: string | null;
  migratedTo?: string | null;
}

function isLive(t?: TaskRowLike | null): boolean {
  return !!t && !t.deletedAt && !t.migratedTo;
}

/**
 * 待领取：**正判定** + 必须活着。
 *
 * 软删与迁出都要挡（否则删掉的任务仍会被派发 —— 见 board-view 的历史注释）。
 */
export function isPending(t?: TaskRowLike | null): boolean {
  return isLive(t) && t?.status === TASK_STATUS.PENDING;
}

/** 已领取（在干、还没交付）。 */
export function isClaimed(t?: TaskRowLike | null): boolean {
  return isLive(t) && t?.status === TASK_STATUS.CLAIMED;
}

/** 已完成（终态，不会再动）。 */
export function isDone(t?: TaskRowLike | null): boolean {
  return isLive(t) && t?.status === TASK_STATUS.DONE;
}

/** 已取消（终态，不会再动）。 */
export function isCancelled(t?: TaskRowLike | null): boolean {
  return isLive(t) && t?.status === TASK_STATUS.CANCELLED;
}

/**
 * 草稿（#126）：临时态，不是 pending、不是 open、不是终态。
 * 所有 `status='pending'` 的取任务路径天然排除它——不需要在每条 SQL 里补条件。
 */
export function isPlan(t?: TaskRowLike | null): boolean {
  return isLive(t) && t?.status === TASK_STATUS.PLAN;
}

/**
 * 终态：done / cancelled。
 * 依赖闸门用它判「这一条不会再动了，别永久挡住后面的人」（旧口径把 archived 也算终态）。
 */
export function isTerminal(t?: TaskRowLike | null): boolean {
  return isLive(t) && (t?.status === TASK_STATUS.DONE || t?.status === TASK_STATUS.CANCELLED);
}

/** 活跃（还可以继续推进）：pending / claimed。 */
export function isOpenTask(t?: TaskRowLike | null): boolean {
  return isLive(t) && (t?.status === TASK_STATUS.PENDING || t?.status === TASK_STATUS.CLAIMED);
}

// ─── 跃迁表（声明式状态机）─────────────────────────────────────────────
//
// 上面的词表回答「是什么」，这张表回答「**能从哪到哪**」。每条边都对应一个
// 实际写入口的守卫（2026-11-19 收敛时逐条从代码反推）：
//
//   pending → claimed    repo.claimTask（原子 WHERE）+ repo.alignClaimedFromSnapshot
//   pending → done       repo.closeOpenTask（用户面板收口，done 分支）
//   pending → cancelled  repo.tombstoneAsCancelled / closeOpenTask（cancel 分支）
//   pending → plan       repo.switchPlanStatus（#126 双向之一）
//   plan    → pending    repo.switchPlanStatus（#126 双向之一）
//   plan    → claimed    repo.alignClaimedFromSnapshot（外部 DAG 说在跑；罕见但口径允许）
//   plan    → cancelled  repo.tombstoneAsCancelled（非终态一律定格）
//   claimed → done       repo.completeTask / closeOpenTask（done 分支）
//   claimed → cancelled  repo.tombstoneAsCancelled / closeOpenTask（cancel 分支）
//   done / cancelled     终态，无出边。feedback（重开派生）/ 搬家是「派生新号」，不改旧行状态。
//
// 性质：**只声明不强制**。真正的并发安全由 repo/tasks.ts 里带 WHERE 守卫的
// 原子 UPDATE 保证——状态机在业务层替代不了 SQL 的原子性，做成运行时强制
// 只会变成第二道守卫、第二真值源。这张表的用途：
//   1. 新增状态时一眼看到影响面（要补哪些边、改哪些守卫）；
//   2. 作单测靶子（终态无出边、每条边都有归属入口、未知状态一律挡）；
//   3. 读代码时它是「合法流转」的单一出处，不用再翻五个函数拼全景。

export const TASK_TRANSITIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  [TASK_STATUS.PENDING]: Object.freeze([
    TASK_STATUS.CLAIMED,
    TASK_STATUS.DONE,
    TASK_STATUS.CANCELLED,
    TASK_STATUS.PLAN,
  ]),
  [TASK_STATUS.PLAN]: Object.freeze([TASK_STATUS.PENDING, TASK_STATUS.CLAIMED, TASK_STATUS.CANCELLED]),
  [TASK_STATUS.CLAIMED]: Object.freeze([TASK_STATUS.DONE, TASK_STATUS.CANCELLED]),
  [TASK_STATUS.DONE]: Object.freeze([]),
  [TASK_STATUS.CANCELLED]: Object.freeze([]),
});

/** from 能否一步转到 to。未知状态一律 false（宁可挡住也不放行——同正判定哲学）。 */
export function canTransition(from: unknown, to: unknown): boolean {
  const edges = TASK_TRANSITIONS[String(from)];
  return !!edges && edges.includes(String(to));
}
