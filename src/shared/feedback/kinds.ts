// 派生类型（反馈的几种行为）：词汇表 + 特性表。**唯一的分类真相**。
//
// 三个 kind 的差异只有三组正交属性：
//   · 父任务处置 —— 取代（reopen）/ 保留（comment、fork）；
//   · 轮次     —— +1（新一轮）/ 继承（复制的是同一代内容）；
//   · 正文字形 —— 信封（标题 + 锚定 + 本轮反馈 + 引用行）/ 逐字复制。
//
// 为什么是「数据表 + 两个小函数」而不是散落的 if / 三个各自 switch 的子类：
//   读取方（任务链标签、childRoundCount、CLI 帮助、列表徽标）都只该问
//   「这个 kind 的特性是什么」，而不该各自按字符串分支——新增一种派生时
//   只要在表里加一行，漏一处会在类型层面报缺项。
//
// 词汇面**故意不统一**：`localtask.reopen` 这条 action 只认 reopen / comment
// （fork 从 `localtask add --fork-of` 进），所以 parseDerivationKind 不复用整张表。
//
// 纯函数、零依赖：服务端、前端、CLI 渲染共用这一份。

/** 全部派生类型（与 task_links.type 的取值集合一致）。 */
export type DerivationKind = 'reopen' | 'comment' | 'fork';

/** `localtask.reopen` 接受的派生类型（fork 不从这个入口进）。 */
export type FeedbackKind = 'reopen' | 'comment';

/** 一种派生的特性。三个字段互相正交，组合起来才是行为。 */
export interface KindTraits {
  /** 展示名（链节点标签 / 列表徽标 / CLI 帮助共用）。 */
  label: string;
  /** 父任务如何处置：取代（未完成的父任务作废）/ 保留（父任务继续活着）。 */
  parent: 'supersede' | 'keep';
  /** 轮次：新一轮（+1）/ 继承（与父同代）。 */
  round: 'increment' | 'inherit';
  /** 正文字形：信封（带父任务引用行）/ 逐字复制。 */
  body: 'envelope' | 'verbatim';
  /** 是否计入 childRoundCount（「本条已被下一轮取代」的判据）。 */
  countsAsRound: boolean;
}

/**
 * 特性表。改这里之前先确认三件事：
 *   1. `parent` 与 `countsAsRound` 不一致时，链尖判定与列表徽标会分叉；
 *   2. `round: 'increment'` 与 `body: 'verbatim'` 的组合会让正文里的引用行轮次与任务行轮次不符；
 *   3. 新增 kind 要同步 `task_links` 的 CHECK（见 v14.sql）与 UI 词表。
 */
export const KIND_TRAITS: Record<DerivationKind, KindTraits> = {
  reopen: { label: '反馈', parent: 'supersede', round: 'increment', body: 'envelope', countsAsRound: true },
  comment: { label: '评论', parent: 'keep', round: 'increment', body: 'envelope', countsAsRound: false },
  fork: { label: '分支', parent: 'keep', round: 'inherit', body: 'verbatim', countsAsRound: false },
};

/** 全部 kind（顺序稳定，供注册表 / 帮助文本遍历）。 */
export const DERIVATION_KINDS: readonly DerivationKind[] = ['reopen', 'comment', 'fork'];

/** 归一 `localtask.reopen` 的 kind 入参：只有 'comment' 是特例，其余一律 reopen。 */
export function parseDerivationKind(raw: unknown): FeedbackKind {
  return raw === 'comment' ? 'comment' : 'reopen';
}

/** 窄化：任意字符串是不是一个已知派生类型。 */
export function isDerivationKind(raw: unknown): raw is DerivationKind {
  return typeof raw === 'string' && Object.prototype.hasOwnProperty.call(KIND_TRAITS, raw);
}

/** 特性查询：未知 kind 退回 reopen 的特性（脏数据不炸读取方，调用方按需记 warning）。 */
export function traitsOf(kind: unknown): KindTraits {
  return isDerivationKind(kind) ? KIND_TRAITS[kind] : KIND_TRAITS.reopen;
}
