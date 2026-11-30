// repo.remove —— 由 .tool/migrate-module.mjs 从 legacy 形态迁来（模板形态：一条 action 一个文件）。
//
// 契约（zod schema）就声明在本文件里——入参类型由基类泛型模板封装；本文件只做「声明 + 实现」，业务在服务层。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as serviceNs from '../service.js';
const service: any = serviceNs;

/** repo.remove 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  id: z.string(),
  force: z.boolean().optional().describe('连同该仓库名下的队列（topic）与其中的任务一起删（不可恢复）'),
});

export class RepoRemoveAction extends ActionBase<typeof input> {
  @action({
    id: 'repo.remove',
    cli: ['repo', 'remove'],
    http: ['DELETE', '/api/repos/:id'],
    summary: '移除登记（不动磁盘文件）',
    args: ['id'],
    input,
    render: (r: any) => `已移除登记: ${r.name}（磁盘文件未动）`
      + (r.queues ? `；连带删掉 ${r.queues} 条队列、${r.tasks} 条任务` : ''),
  })
  override async run(ctx: ActionInput<this['_input']>) {

      return service.removeRepo(ctx.id, { force: !!ctx.force });
  
  }
}
