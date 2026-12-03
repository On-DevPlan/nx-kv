// 验收反馈（feedback）：对着已交付的任务提意见，派生下一轮。
// 轮次 +1；父任务未完成则被取代（cancelled + superseded_by；done 保持 done，基类 plan 处理）；
// 计入 childRoundCount（「本条已被下一轮取代」的判据）。
// 正文 = 标题行（原题 + 反馈第 N 轮）+ 本轮反馈，**不带历史**——反馈域只编排上下文，
// 原始需求在父任务行、历轮总结在各自 `tasks.feedback`，正文再抄就是第 N 份副本。
import { FeedbackModel, type DeriveInput } from './base.js';
import { FEEDBACK_HEADING, appendFeedback, feedbackRoundBody } from './primitives.js';

export class AcceptFeedback extends FeedbackModel {
  readonly type = 'feedback';
  readonly label = '反馈';
  readonly body = 'round';
  readonly roundDelta = 1;
  readonly countsRound = true;
  protected readonly parentAction = 'supersede';

  protected buildBody(input: DeriveInput, round: number): string {
    const fb = this.feedbackOf(input);
    // 没提意见 → 正文不动（不是「清空」）：派生一条与父同文的下一轮没有意义，
    // 调用方此时应当报参数缺失，这里只保证不破坏内容。
    if (!fb) return String(input.parent?.text ?? '');

    const heading = String(input.heading ?? '').trim() || FEEDBACK_HEADING;
    // 自定义段名（历史兼容：面板可传 `## 反馈修改`）→ 回到「追加一段」的口径：
    // 段名本身就是「在后面加一块」的语义，与轮次正文（整篇重建）不是一回事。
    if (heading !== FEEDBACK_HEADING) {
      return appendFeedback({
        base: input.parent?.text,
        heading,
        quote: input.quote,
        feedback: fb,
        bold: input.bold ?? true,
      });
    }
    return feedbackRoundBody({ title: input.title, round, quote: input.quote, feedback: fb });
  }
}
