// 分支：正文逐字复制，源任务不动，轮次继承（复制的是同一代内容）。

import { Derivation } from './base.js';

export class ForkDerivation extends Derivation {
  readonly kind = 'fork' as const;
  readonly label = '分支';
  protected override readonly fallbackTitle = '分支';

  protected compose(): string {
    return String(this.request.origin.body || '');
  }

  protected override round(): number {
    return this.request.parentRound;
  }
}
