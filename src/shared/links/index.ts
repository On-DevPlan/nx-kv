// 派生边模型注册表：**类型 → 类实例**的唯一映射，词表（kinds.ts）从它派生。
//
// 加一种派生行为只改 3 处：
//   1. 写一个子类（反馈域继承 FeedbackModel，提交侧直接继承 LinkModel）；
//   2. 在 LINK_MODELS 里加一个实例；
//   3. 迁移脚本放宽 `task_links.type` 的 CHECK。
// 反馈域名单不手写：`FEEDBACK_MODELS` 由 `instanceof FeedbackModel` 过滤得出，
// 「继承了谁」与「属于反馈域」是同一个事实。提交侧没有分派点（见 base.ts 头注）。
import { FeedbackModel, LinkModel } from './base.js';
import { ReopenFeedback } from './reopen.js';
import { CommentFeedback } from './comment.js';
import { ForkLink } from './fork.js';
import { MoveLink } from './move.js';

export * from './base.js';
export * from './primitives.js';
export { ReopenFeedback } from './reopen.js';
export { CommentFeedback } from './comment.js';
export { ForkLink } from './fork.js';
export { MoveLink } from './move.js';

/** 全部派生边模型（= `task_links.type` 的全集，顺序决定词表顺序）。 */
export const LINK_MODELS: readonly LinkModel[] = Object.freeze([
  new ReopenFeedback(),
  new CommentFeedback(),
  new ForkLink(),
  new MoveLink(),
]);

/** 反馈域（`localtask.reopen` 能落下的类型）——由继承关系派生，不是第二份手写列表。 */
export const FEEDBACK_MODELS: readonly LinkModel[] = Object.freeze(
  LINK_MODELS.filter((m) => m instanceof FeedbackModel),
);

const BY_TYPE = new Map<string, LinkModel>(LINK_MODELS.map((m) => [m.type, m]));

/** 未知类型 → 退回 reopen（脏数据不炸读取方，与原 `traitsOf` 口径一致）。 */
const FALLBACK = BY_TYPE.get('reopen') as LinkModel;

/** 按 type 取模型；未注册的值退回 reopen。 */
export function modelOf(kind: unknown): LinkModel {
  return BY_TYPE.get(String(kind ?? '')) ?? FALLBACK;
}

/** 按 type 取模型；未注册返回 null（需要区分「脏值」时用这个）。 */
export function findModel(kind: unknown): LinkModel | null {
  return BY_TYPE.get(String(kind ?? '')) ?? null;
}
