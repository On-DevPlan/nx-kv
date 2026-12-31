// localtask.close-many —— 由 .tool/migrate-module.mjs 从 legacy 形态迁来（模板形态：一条 action 一个文件）。
//
// 契约（zod schema）就声明在本文件里——入参类型由基类泛型模板封装；本文件只做「声明 + 实现」，业务在服务层。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as serviceNs from '../service.js';
const service: any = serviceNs;

/** localtask.close-many 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  ids: z.array(z.string()).describe("任务编号，逗号分隔或给多次"),
  cwd: z.string().optional(),
  key: z.string().optional(),
  status: z.string().optional().describe("done（标为完成，默认）或 cancelled（取消）"),
  summary: z.string().optional().describe("完成总结（status=done 时可选）"),
  force: z.boolean().optional().describe("忽略任务级时间目标门禁强制完成（仅 status=done；默认 false：未到点会拦进 blocked 不关闭）"),
});

export class LocaltaskCloseManyAction extends ActionBase<typeof input> {
  @action({
    id: 'localtask.close-many',
    cli: ['localtask', 'close-many'],
    http: ['POST', '/api/localtasks/items/close'],
    summary: '批量收口还没结束的任务（按 --ids，定位到 --cwd 主题或 --key）：不要求先领取；--status done 写完成总结，cancelled 只改状态；待领取与已领取都能收（已领取的 agent 侧回执会被忽略），已完成/已取消跳过；带时间目标且未到点的任务默认拦下（--force 强制完成）',
    input,
    render: (d: any) => {
      const done: any = d.closed.map((x: any) => `#${x.id}`).join(' ');
      const verb: any = d.closeStatus === 'cancelled' ? '取消' : '标为完成';
      const claimed: any = d.claimedClosed?.length ? `，其中 ${d.claimedClosed.length} 条已领取` : '';
      const head: any = d.count
        ? `已在主题「${d.name}」${verb} ${d.count} 条未结束任务${claimed}（${done}）`
        : d.blocked?.length
          ? `主题「${d.name}」的任务未${verb}`
          : `主题「${d.name}」没有可${verb}的任务`;
      const skip: any = d.skipped.length
        ? `；跳过 ${d.skipped.map((x: any) => `#${x.id}(${x.status})`).join(' ')}`
        : '';
      const miss: any = d.missing.length ? `；未找到 #${d.missing.join(' #')}` : '';
      const gate: any = d.blocked?.length
        ? `；时间未到拦下 ${d.blocked.map((x: any) => `#${x.id}(剩 ${x.remainingHuman || '—'})`).join(' ')}（确需提前收口加 --force）`
        : '';
      return head + skip + miss + gate;
    },
  })
  override async run(ctx: ActionInput<this['_input']>) {

      return service.closeTasks({
          ids: ctx.ids,
          cwd: ctx.cwd,
          key: ctx.key,
          status: ctx.status,
          summary: ctx.summary,
          force: ctx.force,
        });
  
  }
}
