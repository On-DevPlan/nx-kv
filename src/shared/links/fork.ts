// 分支（fork）：逐字复制父正文，另起一条**并行**任务（`localtask add --fork-of`）。
//
// 为什么不继承 FeedbackModel：
//   · 不消费「一条意见」——没有反馈正文；
//   · 正文是把父任务整份抄一遍，目的恰恰是**保留全部上下文**，与反馈域
//     「只留本轮、历史靠引用」的方向相反；
//   · 父任务不处置：分支出来后两条活并行推进。
// 它也不需要中间层：提交侧没有 `modelOf(kind).plan()` 的分派点——`fork` 由
// `addTask` 的 forkOf 分支直接落边，这条 plan() 只是把规则写在类里备用
// （见 base.ts 头部「为什么提交侧没有中间层」）。
//
// 轮次仍然 +1：`round` 的语义是「链上第几楼」，分支确实加深了一层链。
// 但不计入 childRoundCount——它不是「本条被下一轮取代」。
import { LinkModel, type DeriveInput } from './base.js';

export class ForkLink extends LinkModel {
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
