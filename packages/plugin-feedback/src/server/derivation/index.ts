// 派生板块出口：类型注册表 + 工厂。
// 用 Record<DerivationKind, …> 而不是 switch：新增 kind 时编译期就报缺项。

import type { DerivationKind } from '../tree/refs.js';
import type { Derivation } from './base.js';
import { CommentDerivation } from './comment.js';
import { ForkDerivation } from './fork.js';
import type { DerivationDeps } from './ports.js';
import type { DerivationRequest } from './request.js';
import { ReopenDerivation } from './reopen.js';

export type { DerivationResult } from './base.js';
export { Derivation, DerivationError, FeedbackDerivation } from './base.js';
export { FeedbackEnvelope, FeedbackRef, SelectionQuote } from './envelope.js';
export type { DerivationDeps, TaskGateway, TaskSnapshot } from './ports.js';
export { DerivationRequest } from './request.js';
export { CommentDerivation } from './comment.js';
export { ForkDerivation } from './fork.js';
export { ReopenDerivation } from './reopen.js';

type DerivationCtor = new (deps: DerivationDeps, request: DerivationRequest) => Derivation;

const CTORS: Record<DerivationKind, DerivationCtor> = {
  reopen: ReopenDerivation,
  comment: CommentDerivation,
  fork: ForkDerivation,
};

/** 构造一次派生（command 对象）；执行是 run()。 */
export function derivationOf(
  kind: DerivationKind,
  deps: DerivationDeps,
  request: DerivationRequest,
): Derivation {
  const Ctor = CTORS[kind];
  if (!Ctor) throw new Error(`未知派生类型：${String(kind)}`);
  return new Ctor(deps, request);
}

/** 所有派生都进树。 */
export const TREE_KINDS: readonly DerivationKind[] = Object.keys(CTORS) as DerivationKind[];
