// 划选评论（comment）：并行旁支，父任务照旧活着。
//
// 轮次 +1（链上第几楼与 reopen 一致）；不计入 childRoundCount（不是「派生出了下一轮」）。
//
// 正文形态**与 reopen 同构**：标题行 + 锚定引文 + 本条意见——**不复制父任务正文**。
// 原文在父任务那里（唯一真相），复制过来就是第二份会漂移的副本；agent 要读原文
// 按链去读（提示词段 round.comment 给了 `localtask show --id <父>`）。
// 引文（划选的那几句）留在正文里：它是评论的落点，人读要靠它。
import { FeedbackModel, type DeriveInput } from './base.js';
import { feedbackRoundBody } from './primitives.js';

export class CommentFeedback extends FeedbackModel {
  readonly type = 'comment';
  readonly label = '评论';
  readonly body = 'round';
  readonly roundDelta = 1;
  readonly countsRound = false;
  protected readonly parentAction = 'keep';

  protected buildBody(input: DeriveInput, round: number): string {
    return feedbackRoundBody({
      title: input.title,
      round,
      quote: input.quote,
      feedback: this.feedbackOf(input),
    });
  }
}
