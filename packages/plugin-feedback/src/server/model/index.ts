// 反馈插件的数据模型入口：地址 / 边表 / 三类派生。
//
// 对外只暴露「模型」，不暴露实现细节：
//   宿主侧接线只需要 ① migrate 建表 ② feedbackEdges(db) 取边表 ③ derivationOf(kind) 拿模型。

export type { DerivationKind, EdgeRow, TaskRef } from './refs.js';
export { isTaskRef, refKey } from './refs.js';

export type {
  DerivationInput,
  DerivationResult,
  EdgeStore,
  TaskGateway,
  TaskSnapshot,
} from './derivation.js';
export { Derivation, DerivationError } from './derivation.js';

export { CommentDerivation, ForkDerivation, ReopenDerivation } from './kinds.js';

export { FEEDBACK_SCHEMA_VERSION, feedbackEdges, migrate, type FeedbackEdges } from './store.js';

import { CommentDerivation, ForkDerivation, ReopenDerivation } from './kinds.js';
import type { Derivation } from './derivation.js';
import type { DerivationKind } from './refs.js';

/** 按 kind 取模型实例（无状态，单例即可）。 */
export function derivationOf(kind: DerivationKind): Derivation {
  switch (kind) {
    case 'reopen':
      return REOPEN;
    case 'comment':
      return COMMENT;
    case 'fork':
      return FORK;
    default: {
      // 编译器兜底：新增 kind 而忘了在这里登记会直接报错。
      const never: never = kind;
      throw new Error(`未知派生类型：${String(never)}`);
    }
  }
}

/** 所有「进树」的边类型（供渲染端判断徽标 / 过滤）。 */
export const TREE_KINDS: readonly DerivationKind[] = ['reopen', 'comment', 'fork'];

const REOPEN = new ReopenDerivation();
const COMMENT = new CommentDerivation();
const FORK = new ForkDerivation();
