// 一次派生的输入（不可变值对象）：校验在构造期完成，拿到即合法。

import { isTaskRef } from '../tree/refs.js';
import type { TaskRef } from '../tree/refs.js';
import { SelectionQuote } from './envelope.js';
import type { TaskSnapshot } from './ports.js';

export class DerivationRequest {
  /** 划选原文（已归一化）。 */
  readonly quote: SelectionQuote;

  constructor(
    readonly origin: TaskSnapshot,
    readonly body = '',
    quote: unknown = '',
  ) {
    if (!isTaskRef(origin?.ref)) throw new Error('派生缺少 origin 地址');
    this.quote = SelectionQuote.of(quote);
  }

  get parent(): TaskRef {
    return this.origin.ref;
  }

  get parentRound(): number {
    return Math.max(1, Number(this.origin.round) || 1);
  }

  /** 用户正文（已 trim）。 */
  get text(): string {
    return String(this.body ?? '').trim();
  }

  get isEmpty(): boolean {
    return this.text === '';
  }
}
