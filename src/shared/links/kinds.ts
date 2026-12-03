// 派生边的**词表**：`task_links.type` 的全部取值与它们的展示名。
//
// 这个文件是注册表（`index.ts`）的**投影**，不是真相：词汇、标签、特性全部从模型
// 派生，加一种类型只改注册表，不回这里手写（漏改会出「链上显示裸串」或「轮次算错」）。
//
// 两个语义域（判据：反馈只编排上下文，不产生新活）：
//   反馈域（入口 `localtask.feedback`）：feedback 验收反馈（派生下一轮）/ comment 划选评论（并行旁支）
//   提交域（入口 `localtask add --fork-of`）：fork 分支（复制父正文另起一条）
// 分类是**语义分类**，不是类层级：只有反馈域有中间层（`FeedbackModel`），见 base.ts 头注。
// 边的 `note` 列（v25）已删除；v27 把 `reopen` 更名为 `feedback`（对 v24 二选一的翻案）；
// v28 把 `move` 退出词表——搬队列改原地换归属（advanceSeq），不派生、不写边（见 v28 决策）。
import {
  FEEDBACK_MODELS,
  FeedbackModel,
  LINK_MODELS,
  findModel,
  modelOf,
  type LinkTraits,
} from './index.js';

/** 反馈行为（`localtask.feedback` 的取值集合）。 */
export type FeedbackKind = 'feedback' | 'comment';

/** `task_links.type` 的全部取值。 */
export type LinkKind = FeedbackKind | 'fork';

/** 一种派生边的特性（形状由 `./base.ts` 的 `LinkTraits` 定义）。 */
export type KindTraits = LinkTraits;

/** 全部反馈行为（顺序稳定，供注册表 / 帮助文本遍历）。 */
export const FEEDBACK_KINDS: readonly FeedbackKind[] = FEEDBACK_MODELS.map((m) => m.type as FeedbackKind);

/** `task_links.type` 的全部取值——含提交侧的 fork。 */
export const LINK_KINDS: readonly LinkKind[] = LINK_MODELS.map((m) => m.type as LinkKind);

/**
 * 链节点标签：覆盖 `task_links.type` 的**全部**取值。
 * 这是 CLI `localtask chain`、面板链视图、Markdown 链图的唯一词表——
 * 别在渲染层再写一份 `Record<string, string>`。
 */
export const LINK_LABEL = Object.fromEntries(LINK_MODELS.map((m) => [m.type, m.label])) as Record<LinkKind, string>;

/**
 * 反馈特性表（`feedback` / `comment` 两行）。字段互相正交，组合起来才是行为——
 * 这里只是模型的只读投影：要「做什么」用 `modelOf(kind).plan()`，只需要「叫什么」才读这张表。
 */
export const FEEDBACK_TRAITS = Object.fromEntries(
  FEEDBACK_MODELS.map((m) => [m.type, m.traits]),
) as Record<FeedbackKind, KindTraits>;

/**
 * 计入 `childRoundCount` 的边类型（= 「派生出了下一轮」的判据）。
 * 由模型自身的 `countsRound` 派生（目前只有 feedback）。此常量被仓储层拼进 SQL，
 * 让判据由数据表达，而不是在每处查询里重复 `type = 'feedback'`。
 */
export const ROUND_LINK_KINDS: readonly LinkKind[] = LINK_MODELS
  .filter((m) => m.countsRound)
  .map((m) => m.type as LinkKind);

/** 归一 `localtask.feedback` 的 kind 入参：只有 'comment' 是特例，其余一律 feedback。 */
export function parseFeedbackKind(raw: unknown): FeedbackKind {
  return raw === 'comment' ? 'comment' : 'feedback';
}

/** 窄化：任意字符串是不是一个反馈行为。注意 `fork` **不是**。 */
export function isFeedbackKind(raw: unknown): raw is FeedbackKind {
  return typeof raw === 'string' && (FEEDBACK_KINDS as readonly string[]).includes(raw);
}

/** 窄化：任意字符串是不是一个 `task_links.type`。 */
export function isLinkKind(raw: unknown): raw is LinkKind {
  return typeof raw === 'string' && (LINK_KINDS as readonly string[]).includes(raw);
}

/**
 * 反馈特性查询：**只查反馈域**。非反馈值（`fork` / 脏串）一律退回 feedback——
 * 它回答的是「这个反馈行为有什么特性」，不是「这条边是什么」（后者用 `findModel`）。
 * 域判定用 `instanceof FeedbackModel`，继承关系本身就是判据（见 base.ts 头注）。
 */
export function traitsOf(kind: unknown): KindTraits {
  const m = findModel(kind);
  return m instanceof FeedbackModel ? m.traits : modelOf('feedback').traits;
}

/** 标签查询：未知值原样返回（渲染层不该因为多一个脏值就崩）。 */
export function linkLabelOf(kind: unknown): string {
  const k = typeof kind === 'string' ? kind : '';
  return (LINK_LABEL as Record<string, string>)[k] ?? k;
}

/** 派生计划：一次调用拿到「正文 / 轮次 / 父任务处置」。服务层只走这一个入口。 */
export { modelOf, findModel } from './index.js';
export type { DeriveInput, DerivePlan, ParentSnapshot, LinkModel } from './index.js';
