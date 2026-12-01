// 派生边模型注册表：**类型 → 类实例**的唯一映射，词表从它派生。
//
// 加一种派生行为的正确姿势（以前要改 4 处：词汇表 + 特性表 + CHECK + 渲染表）：
//   1. 在 model/ 下写一个子类（继承 FeedbackModel 或 SubmitModel）；
//   2. 在这里注册；
//   3. 迁移脚本放宽 `task_links.type` 的 CHECK。
// kinds.ts 的 `LINK_KINDS` / `LINK_LABEL` / `FEEDBACK_TRAITS` / `ROUND_LINK_KINDS`
// 全部从这份注册表生成，不再有第二份需要同步。
import { LinkModel } from './base.js';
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

/** 反馈域（`localtask.reopen` 能落下的类型）——顺序稳定，供帮助文本与遍历使用。 */
export const FEEDBACK_MODELS: readonly LinkModel[] = Object.freeze([
  new ReopenFeedback(),
  new CommentFeedback(),
]);

/** 提交域（`localtask add --fork-of` / `localtask update --project`）。 */
export const SUBMIT_MODELS: readonly LinkModel[] = Object.freeze([
  new ForkLink(),
  new MoveLink(),
]);

/** 全部派生边模型（= `task_links.type` 的全集）。 */
export const LINK_MODELS: readonly LinkModel[] = Object.freeze([
  ...FEEDBACK_MODELS,
  ...SUBMIT_MODELS,
]);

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
