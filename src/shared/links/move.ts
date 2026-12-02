// 搬队列（move）：同一条活换归属队列（`localtask update --project`）。
// 连正文都不拼——换的是「活归谁」，不是「这一轮看到什么」；轮次**不变**
//（roundDelta 0：搬队列不是新一轮）；父任务定格（freeze）：原位置留 tombstone，
// 链尖不再从它延伸——否则「这条是否已有下一轮」会被算成有，而实际只是换了个队列。
// v23 之前它冒充 `reopen`：childRoundCount 把它数成一轮、链标签显示「反馈」、
// 顺链走尖又不认它——一个字符串表达两件事，三个读取方各给一个矛盾答案。
// `relocateTask` 直接写 `type='move'`，不按 kind 分派，plan() 没有调用方（见 base.ts 头注）。
import { LinkModel, type DeriveInput } from './base.js';

export class MoveLink extends LinkModel {
  readonly type = 'move';
  readonly label = '搬队列';
  readonly body = 'none';
  readonly roundDelta = 0;
  readonly countsRound = false;
  protected readonly parentAction = 'freeze';

  protected buildBody(input: DeriveInput): string {
    return String(input.parent?.text ?? '');
  }
}
