// system.verify —— 库一致性校验（只读）。
//
// 存储维护能力归入 system 域，CLI 不暴露 db 级别命令；业务实现在 system/service.ts。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as serviceNs from '../service.js';
const service: any = serviceNs;

const input = z.object({});

export class SystemVerifyAction extends ActionBase<typeof input> {
  @action({
    id: 'system.verify',
    cli: ['system', 'verify'],
    http: null,
    summary: '逐项校验：版本/行数/状态分布/正文哈希/seq 对应/外键/完整性',
    input,
    render: (d: any) => service.renderVerify(d),
  })
  override async run(_ctx: ActionInput<this['_input']>) {
    return service.verify();
  }
}
