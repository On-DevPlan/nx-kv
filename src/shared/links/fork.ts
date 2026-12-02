// 分支（fork）：逐字复制父正文，另起一条**并行**任务（`localtask add --fork-of`）。
// 不继承 FeedbackModel：不消费「一条意见」，正文整份抄（目的恰恰是保留全部上下文），
// 父任务不处置——两条活并行推进。提交侧没有 `plan()` 的分派点（fork 走 addTask 的
// forkOf 分支直接落边），本类的作用是让词表 / 标签 / 计轮判据从注册表生成（见 base.ts 头注）。
// 轮次仍 +1：`round` 的语义是「链上第几楼」，分支确实加深了一层链；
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
