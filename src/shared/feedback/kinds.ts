// 反馈行为的特性表：**唯一的分类真相**。
//
// 边界（先读这一条）：反馈域只有两个行为——`reopen`（验收反馈 → 派生新一轮并取代旧任务）
// 与 `comment`（划选评论 → 并行旁支，父任务照旧活着）。两者的共同形态是「用户对着一条
// 已完成 / 已交付的任务提意见」，都由 `localtask.reopen` 收口，**都不经 `localtask add`**。
//
// `fork`（分支）不在本表里，它是 `localtask add --fork-of` 写出的派生边，属于**提交任务**
// 一侧：用户提交的是一条新任务，只是顺手记下「从哪来」。把它当反馈会立刻出现两处矛盾——
// 它没有反馈正文（逐字复制父正文）、也没有父任务处置（父任务不取消、不取代）。
// S1 曾把 fork 登记进来（照搬参考分支的分类），已按此边界撤回。
//
// 因此有两层词汇，别混：
//   · `FEEDBACK_KINDS`（reopen / comment）→ 有行为特性，读 `FEEDBACK_TRAITS`；
//   · `LINK_KINDS`（reopen / comment / fork）→ 只是 `task_links.type` 的取值集合，
//     多出提交侧的 fork 与历史别名 feedback，读取方只需要标签时查 `LINK_LABEL`。
//
// 为什么是「数据表 + 两个小函数」而不是散落的 if / 三个各自 switch 的子类：
//   读取方（任务链标签、childRoundCount、CLI 帮助、列表徽标）都只该问
//   「这个行为有什么特性」，而不该各自按字符串分支——新增一种时只要在表里加一行，
//   漏一处会在类型层面报缺项。
//
// 纯函数、零依赖：服务端、前端、CLI 渲染共用这一份。

/** 反馈行为（`localtask.reopen` 的取值集合）。 */
export type FeedbackKind = 'reopen' | 'comment';

/** `task_links.type` 的全部**现行**取值（比反馈词汇宽，含提交侧的 fork）。 */
export type LinkKind = FeedbackKind | 'fork';

/** `feedback` 是 `reopen` 的历史别名：v14 之前两类入口各写一个值，只读兼容。 */
export type LegacyLinkKind = 'feedback';

/** 一种反馈行为的特性。四个字段互相正交，组合起来才是行为。 */
export interface KindTraits {
  /** 展示名（链节点标签 / 列表徽标 / CLI 帮助共用）。 */
  label: string;
  /** 父任务如何处置：取代（未完成的父任务作废）/ 保留（父任务继续活着）。 */
  parent: 'supersede' | 'keep';
  /** 轮次：新一轮（+1）。两种反馈行为都是新一轮——评论也是一条独立的任务行。 */
  round: 'increment' | 'inherit';
  /** 正文字形：信封（带父任务引用行）。 */
  body: 'envelope' | 'verbatim';
  /** 是否计入 childRoundCount（「本条已被下一轮取代」的判据）。 */
  countsAsRound: boolean;
}

/**
 * 反馈特性表。改这里之前先确认三件事：
 *   1. `parent` 与 `countsAsRound` 不一致时，链尖判定与列表徽标会分叉；
 *   2. `body: 'verbatim'` 的组合会让正文里的引用行轮次与任务行轮次不符
 *      ——反馈域不该出现这种组合（提交侧的 fork 才是逐字复制）；
 *   3. 新增行为要同步 `task_links` 的 CHECK（见 v14.sql）与 UI 词表。
 */
export const FEEDBACK_TRAITS: Record<FeedbackKind, KindTraits> = {
  reopen: { label: '反馈', parent: 'supersede', round: 'increment', body: 'envelope', countsAsRound: true },
  comment: { label: '评论', parent: 'keep', round: 'increment', body: 'envelope', countsAsRound: false },
};

/** 全部反馈行为（顺序稳定，供注册表 / 帮助文本遍历）。 */
export const FEEDBACK_KINDS: readonly FeedbackKind[] = ['reopen', 'comment'];

/** `task_links.type` 的全部现行取值——含提交侧的 fork，不含历史别名 feedback。 */
export const LINK_KINDS: readonly LinkKind[] = ['reopen', 'comment', 'fork'];

/**
 * 链节点标签：覆盖 `task_links.type` 的**全部**取值（含提交侧 fork 与历史别名）。
 * 这是 CLI `localtask chain` 与面板链视图的唯一词表——别在渲染层再写一份 Record。
 */
export const LINK_LABEL: Record<LinkKind | LegacyLinkKind, string> = {
  reopen: '反馈',
  comment: '评论',
  fork: '分支',
  feedback: '反馈',
};

/** 归一 `localtask.reopen` 的 kind 入参：只有 'comment' 是特例，其余一律 reopen。 */
export function parseFeedbackKind(raw: unknown): FeedbackKind {
  return raw === 'comment' ? 'comment' : 'reopen';
}

/** 窄化：任意字符串是不是一个反馈行为。注意 `fork` **不是**（那是提交侧的边）。 */
export function isFeedbackKind(raw: unknown): raw is FeedbackKind {
  return typeof raw === 'string' && Object.prototype.hasOwnProperty.call(FEEDBACK_TRAITS, raw);
}

/** 特性查询：未知（含 fork / feedback 以外的脏值）退回 reopen，脏数据不炸读取方。 */
export function traitsOf(kind: unknown): KindTraits {
  return isFeedbackKind(kind) ? FEEDBACK_TRAITS[kind] : FEEDBACK_TRAITS.reopen;
}
