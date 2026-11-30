// 划选评论：并行旁支，原任务继续活着（同一任务可有多条评论边）。

import { FeedbackDerivation } from './base.js';

export class CommentDerivation extends FeedbackDerivation {
  readonly kind = 'comment' as const;
  readonly label = '评论';
  protected override readonly fallbackTitle = '评论';
}
