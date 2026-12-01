// 派生边的**词表**：`task_links.type` 的全部取值与它们的展示名。
//
// 这个文件现在是**投影**，不是真相：每种边类型都有一个模型类（见同目录 `base.ts` 与四个子类），
// 词汇、标签、特性、轮次判据全部从注册表派生。以前这里是手写常量表，加一种类型
// 要同时改 vocabulary / traits / CHECK / 渲染表四处，任何一处漏了就出现「链上显示
// 裸串」或「轮次算错」（v23 的 move 冒充 reopen 就是漏改的后果）。
//
// 两个语义域（判据：反馈只编排上下文，不产生新活）：
//
//   反馈域（入口 `localtask.reopen`）
//     · reopen  —— 验收反馈：派生新一轮，父任务被取代（done 保持 done）
//     · comment —— 划选评论：并行旁支，父任务照旧活着
//
//   提交域（入口 `localtask add --fork-of` / `localtask update --project`）
//     · fork    —— 分支：复制父正文另起一条并行任务
//     · move    —— 搬队列：同一轮换归属，父任务定格
//
// 这两组是**语义分类**，不是类层级：只有反馈域有中间层（`FeedbackModel`），
// 因为只有它有分派点（`modelOf(kind).plan()` 只被 `deriveFeedback` 调用）。
// 提交侧两个类型直接继承 `LinkModel`，详见 `./base.ts` 头部。
//
// 历史的 `feedback` 别名已在 v24 删除；v25 起 `task_links` 不再有 `note` 列
// （反馈正文在子任务正文里，边的 note 是第三份副本）。
//
// 零依赖：只 import 同目录下的 model/（纯计算，不碰 node: / db），
// 服务端、CLI 渲染、前端面板共用同一份。
import {
  FEEDBACK_MODELS,
  FeedbackModel,
  LINK_MODELS,
  findModel,
  modelOf,
  type LinkTraits,
} from './index.js';

/** 反馈行为（`localtask.reopen` 的取值集合）。 */
export type FeedbackKind = 'reopen' | 'comment';

/** `task_links.type` 的全部取值。 */
export type LinkKind = FeedbackKind | 'fork' | 'move';

/** 一种派生边的特性（形状由 `./base.ts` 的 `LinkTraits` 定义）。 */
export type KindTraits = LinkTraits;

/** 全部反馈行为（顺序稳定，供注册表 / 帮助文本遍历）。 */
export const FEEDBACK_KINDS: readonly FeedbackKind[] = FEEDBACK_MODELS.map((m) => m.type as FeedbackKind);

/** `task_links.type` 的全部取值——含提交侧的 fork / move。 */
export const LINK_KINDS: readonly LinkKind[] = LINK_MODELS.map((m) => m.type as LinkKind);

/**
 * 链节点标签：覆盖 `task_links.type` 的**全部**取值。
 * 这是 CLI `localtask chain`、面板链视图、Markdown 链图的唯一词表——
 * 别在渲染层再写一份 `Record<string, string>`。
 */
export const LINK_LABEL = Object.fromEntries(LINK_MODELS.map((m) => [m.type, m.label])) as Record<LinkKind, string>;

/**
 * 反馈特性表（`reopen` / `comment` 两行）。
 *
 * 字段互相正交，组合起来才是行为——真正的行为在模型类里，这里只是它的只读投影：
 * 需要「做什么」用 `modelOf(kind).plan()`，只需要「叫什么」才读这张表。
 */
export const FEEDBACK_TRAITS = Object.fromEntries(
  FEEDBACK_MODELS.map((m) => [m.type, m.traits]),
) as Record<FeedbackKind, KindTraits>;

/**
 * 计入 `childRoundCount` 的边类型（= 「派生出了下一轮」的判据）。
 *
 * 由模型自身的 `countsRound` 派生：只有 reopen 为真（comment / fork 是旁支新活，
 * move 是同一轮换队列）。此常量被仓储层拼进 SQL，让判据由数据表达，
 * 而不是在每处查询里重复 `type = 'reopen'`。
 */
export const ROUND_LINK_KINDS: readonly LinkKind[] = LINK_MODELS
  .filter((m) => m.countsRound)
  .map((m) => m.type as LinkKind);

/** 归一 `localtask.reopen` 的 kind 入参：只有 'comment' 是特例，其余一律 reopen。 */
export function parseFeedbackKind(raw: unknown): FeedbackKind {
  return raw === 'comment' ? 'comment' : 'reopen';
}

/** 窄化：任意字符串是不是一个反馈行为。注意 `fork` / `move` **不是**。 */
export function isFeedbackKind(raw: unknown): raw is FeedbackKind {
  return typeof raw === 'string' && (FEEDBACK_KINDS as readonly string[]).includes(raw);
}

/** 窄化：任意字符串是不是一个 `task_links.type`。 */
export function isLinkKind(raw: unknown): raw is LinkKind {
  return typeof raw === 'string' && (LINK_KINDS as readonly string[]).includes(raw);
}

/**
 * 反馈特性查询：**只查反馈域**。
 *
 * 非反馈值（`fork` / `move` / 脏串）一律退回 reopen——这是这张表的既有契约：
 * 它回答的是「这个反馈行为有什么特性」，不是「这条边是什么」。要问后者用
 * `findModel(kind)` 或 `linkLabelOf(kind)`。
 *
 * 域判定用 `instanceof FeedbackModel`，不用 `domain` 字段：那个字段只有
 * `'feedback' | 'submit'` 两个值、只有一个消费方（就是这里），等价于一个
 * 布尔判断却要四处在子类里声明。继承关系本身就是判据（见 ./base.ts 头部）。
 */
export function traitsOf(kind: unknown): KindTraits {
  const m = findModel(kind);
  return m instanceof FeedbackModel ? m.traits : modelOf('reopen').traits;
}

/** 标签查询：未知值原样返回（渲染层不该因为多一个脏值就崩）。 */
export function linkLabelOf(kind: unknown): string {
  const k = typeof kind === 'string' ? kind : '';
  return (LINK_LABEL as Record<string, string>)[k] ?? k;
}

/** 派生计划：一次调用拿到「正文 / 轮次 / 父任务处置」。服务层只走这一个入口。 */
export { modelOf, findModel } from './index.js';
export type { DeriveInput, DerivePlan, ParentSnapshot, LinkModel } from './index.js';
