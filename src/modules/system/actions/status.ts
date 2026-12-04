// system.status —— 库状态诊断（只读）。
//
// 存储维护能力归入 system 域，CLI 不暴露 db 级别命令；业务实现在 system/service.ts。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as serviceNs from '../service.js';
const service: any = serviceNs;

const input = z.object({});

export class SystemStatusAction extends ActionBase<typeof input> {
  @action({
    id: 'system.status',
    cli: ['system', 'status'],
    http: null,
    summary: '库状态：路径、user_version、各表行数、任务状态分布（只读，不升级）',
    input,
    render: (d: any) => service.renderStatus(d),
  })
  override async run(_ctx: ActionInput<this['_input']>) {
    return service.status();
  }
}
