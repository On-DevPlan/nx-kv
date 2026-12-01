// 派生边的词汇表：**唯一的分类真相**。
//
// 先读边界：`task_links.type` 有四种**现行**取值，它们分属两个语义域——
//
//   反馈域（用户对着一条已交付的任务提意见，入口 `localtask.reopen`）
//     · reopen  —— 验收反馈：派生新一轮，父任务被取代（done 保持 done，其余 cancelled）
//     · comment —— 划选评论：并行旁支，父任务照旧活着
//
//   提交域（用户提交一条新任务，入口 `localtask.add` / `localtask.update`）
//     · fork    —— 分支：复制父正文另起一条并行任务，父任务不动
//     · move    —— 搬队列：同一条任务换队列（同一轮），父任务定格为 cancelled
//
// 为什么 fork 与 move 不在 `FEEDBACK_TRAITS` 里：反馈行为的共同形态是「对着已交付
// 的任务提意见」。fork 逐字复制父正文、无反馈正文；move 连正文都不拼，只是换了
// 队列归属。把它们当反馈会立刻出现矛盾（谁处置父任务？轮次 +1 还是不变？）。
//
// 为什么 `reopen` 与 `move` 必须分开（v23 的核心）：
//   两者共用 type 时，「这条任务是否已有下一轮」有三个互相矛盾的答案——
//   childRoundCount 按 `type='reopen'` 的入边计数（把搬队列算成一轮）、
//   `ext_superseded_by` 为空（顺链走尖不认它）、链标签显示「反馈」（搬队列没有反馈）。
//   一个字符串表达两件事，读取方就只能靠 note 文本互相猜 —— 而 note 是自由文本。
//
// 三层词汇，别混：
//   · `FEEDBACK_KINDS`（reopen / comment）→ 有行为特性，读 `FEEDBACK_TRAITS`；
//   · `LINK_KINDS`（+ fork / move）→ `task_links.type` 的全部现行取值；
//   · `LEGACY_LINK_KINDS`（feedback）→ 历史别名，只读兼容，不再写入。
//
// 纯函数、零依赖：服务端、CLI 渲染、前端面板共用这一份。

/** 反馈行为（`localtask.reopen` 的取值集合）。 */
export type FeedbackKind = 'reopen' | 'comment';

/** `task_links.type` 的全部**现行**取值。 */
export type LinkKind = FeedbackKind | 'fork' | 'move';

/** `feedback` 是 `reopen` 的历史别名：v14 之前两类入口各写一个值，只读兼容。 */
export type LegacyLinkKind = 'feedback';

/** 一种反馈行为的特性。字段互相正交，组合起来才是行为。 */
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
 *   3. 新增行为要同步 `task_links` 的 CHECK（见 v23.sql）与 UI 词表。
 */
export const FEEDBACK_TRAITS: Record<FeedbackKind, KindTraits> = {
  reopen: { label: '反馈', parent: 'supersede', round: 'increment', body: 'envelope', countsAsRound: true },
  comment: { label: '评论', parent: 'keep', round: 'increment', body: 'envelope', countsAsRound: false },
};

/** 全部反馈行为（顺序稳定，供注册表 / 帮助文本遍历）。 */
export const FEEDBACK_KINDS: readonly FeedbackKind[] = ['reopen', 'comment'];

/** `task_links.type` 的全部现行取值——含提交侧的 fork / move，不含历史别名。 */
export const LINK_KINDS: readonly LinkKind[] = ['reopen', 'comment', 'fork', 'move'];

/** 历史别名（只读兼容）：`feedback` 曾与 `reopen` 并存，v14 起不再写入。 */
export const LEGACY_LINK_KINDS: readonly LegacyLinkKind[] = ['feedback'];

/**
 * 链节点标签：覆盖 `task_links.type` 的**全部**取值（现行 + 历史别名）。
 * 这是 CLI `localtask chain`、面板链视图、Markdown 链图的唯一词表——
 * 别在渲染层再写一份 `Record<string, string>`。
 */
export const LINK_LABEL: Record<LinkKind | LegacyLinkKind, string> = {
  reopen: '反馈',
  comment: '评论',
  fork: '分支',
  move: '搬队列',
  feedback: '反馈',
};

/**
 * 计入 `childRoundCount` 的边类型（= 「派生出了下一轮」的判据）。
 *
 * 只有 `reopen`：comment / fork 是旁支新活（父任务照旧活着），
 * move 是同一轮换队列（round 不变）。此常量被仓储层拼进 SQL，
 * 让判据由数据表达，而不是在每处查询里重复 `type = 'reopen'`。
 */
export const ROUND_LINK_KINDS: readonly LinkKind[] = ['reopen'];

/** 归一 `localtask.reopen` 的 kind 入参：只有 'comment' 是特例，其余一律 reopen。 */
export function parseFeedbackKind(raw: unknown): FeedbackKind {
  return raw === 'comment' ? 'comment' : 'reopen';
}

/** 窄化：任意字符串是不是一个反馈行为。注意 `fork` / `move` **不是**。 */
export function isFeedbackKind(raw: unknown): raw is FeedbackKind {
  return typeof raw === 'string' && Object.prototype.hasOwnProperty.call(FEEDBACK_TRAITS, raw);
}

/** 窄化：任意字符串是不是一个现行 `task_links.type`。 */
export function isLinkKind(raw: unknown): raw is LinkKind {
  return typeof raw === 'string' && (LINK_KINDS as readonly string[]).includes(raw);
}

/** 窄化：任意字符串是不是一个**可识别**的边类型（现行 + 历史别名）。 */
export function isKnownLinkKind(raw: unknown): raw is LinkKind | LegacyLinkKind {
  return typeof raw === 'string' && Object.prototype.hasOwnProperty.call(LINK_LABEL, raw);
}

/** 特性查询：未知（含 fork / move / feedback 以外的脏值）退回 reopen，脏数据不炸读取方。 */
export function traitsOf(kind: unknown): KindTraits {
  return isFeedbackKind(kind) ? FEEDBACK_TRAITS[kind] : FEEDBACK_TRAITS.reopen;
}

/** 标签查询：未知值原样返回（渲染层不该因为多一个脏值就崩）。 */
export function linkLabelOf(kind: unknown): string {
  const k = typeof kind === 'string' ? kind : '';
  return (LINK_LABEL as Record<string, string>)[k] ?? k;
}
