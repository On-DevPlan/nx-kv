// 分支（fork）：逐字复制父正文，另起一条**并行**任务（`localtask add --fork-of`）。
//
// 为什么它在提交域而不是反馈域：
//   · 不消费「一条意见」——没有反馈正文；
//   · 正文是把父任务整份抄一遍，目的恰恰是**保留全部上下文**，与反馈域
//     「只留本轮、历史靠引用」的方向相反；
//   · 父任务不处置：分支出来后两条活并行推进。
//
// 轮次仍然 +1：`round` 的语义是「链上第几楼」，分支确实加深了一层链。
// 但不计入 childRoundCount——它不是「本条被下一轮取代」。
import { SubmitModel, type DeriveInput } from './base.js';

export class ForkLink extends SubmitModel {
  readonly type = 'fork';
  readonly label = '分支';
  readonly body = 'verbatim';
  readonly roundDelta = 1;
  readonly countsRound = false;
  protected readonly parentAction = 'keep';

  protected buildBody(input: DeriveInput): string {
    return String(input.parent?.text ?? '');
  }
}
