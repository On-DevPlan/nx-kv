// board.remove —— 由 .tool/migrate-module.mjs 从 legacy 形态迁来（模板形态：一条 action 一个文件）。
//
// 契约（zod schema）就声明在本文件里——入参类型由基类泛型模板封装；本文件只做「声明 + 实现」，业务在服务层。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as boardsNs from '../boards.js';
import { orchestrateQuiet } from '../orchestrate.js';
const boards: any = boardsNs;

/** board.remove 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  id: z.string(),
  force: z.boolean().optional().describe('连同该组上下文下的队列（topic）与其中的任务一起删（不可恢复）'),
});

export class BoardRemoveAction extends ActionBase<typeof input> {
  @action({
    id: 'board.remove',
    cli: ['board', 'remove'],
    http: ['DELETE', '/api/boards/:id'],
    summary: '删看板（里面的仓库回到未分组，登记不动）',
    args: ['id'],
    input,
    render: (d: any) => `已删除看板: ${d.removed}（${d.released} 个仓库回到未分组）`
      + (d.queues ? `；连带删掉 ${d.queues} 条队列、${d.tasks} 条任务` : ''),
  })
  override async run(ctx: ActionInput<this['_input']>) {

      const r: any = await boards.removeBoard(ctx.id, { force: !!ctx.force });
      // #199：删组后自动刷新队列（幂等只补不删；失败不拦编排）。
      await orchestrateQuiet();
      return r;
  
  }
}
