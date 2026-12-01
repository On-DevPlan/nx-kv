// 划选评论（comment）：并行旁支，父任务照旧活着。
//
// 行为全貌：
//   · 轮次 +1（也是一条独立任务行，链上第几楼与 reopen 一致）
//   · 父任务**不处置**（同一任务可以评论多次，得到多个并行子节点）
//   · 正文 = 父正文 + 反馈段（**保留父任务上下文**——评论是旁支，一次一跳，
//     它需要在父任务的语境里被读懂）
//   · 不计入 childRoundCount（不是「派生出了下一轮」）
//
// 与 reopen 的差别只有两处：父处置与正文形态。这正是分成两个子类而不是在
// 一个类里写 `if (kind === 'comment')` 的理由——差异是行为，不是参数。
import { FeedbackModel, type DeriveInput } from './base.js';
import { PLAIN_FEEDBACK_HEADING, appendFeedback } from './primitives.js';

export class CommentFeedback extends FeedbackModel {
  readonly type = 'comment';
  readonly label = '评论';
  readonly body = 'append';
  readonly roundDelta = 1;
  readonly countsRound = false;
  protected readonly parentAction = 'keep';

  protected buildBody(input: DeriveInput): string {
    const fb = this.feedbackOf(input);
    if (!fb) return String(input.parent?.text ?? '');
    return appendFeedback({
      base: input.parent?.text,
      heading: String(input.heading ?? '').trim() || PLAIN_FEEDBACK_HEADING,
      quote: input.quote,
      feedback: fb,
      bold: input.bold ?? false,
    });
  }
}
