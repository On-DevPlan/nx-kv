// 验收反馈：旧任务被取代，正文是新一轮的要求。

import type { TaskRef } from '../tree/refs.js';
import { FeedbackDerivation } from './base.js';

export class ReopenDerivation extends FeedbackDerivation {
  readonly kind = 'reopen' as const;
  readonly label = '反馈';
  protected override readonly fallbackTitle = '继续上一轮';

  protected override async afterBind(child: TaskRef): Promise<void> {
    await this.replaceParent(child);
  }
}
