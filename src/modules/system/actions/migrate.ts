// system.migrate —— 库迁移（legacy JSON 导入 / 版本升级链）。
//
// 存储维护能力归入 system 域，CLI 不暴露 db 级别命令；业务实现在 system/service.ts。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as serviceNs from '../service.js';
const service: any = serviceNs;

const input = z.object({
  'dry-run': z.boolean().optional().describe('演练：事务末尾回滚，库与 JSON 都不改'),
  apply: z.boolean().optional().describe('显式执行（默认就是执行，此标志让脚本自证意图）'),
});

export class SystemMigrateAction extends ActionBase<typeof input> {
  @action({
    id: 'system.migrate',
    cli: ['system', 'migrate'],
    http: null,
    summary: '迁移：无标志 = 从 legacy JSON 全量导入；版本落后 = 走升级链（含 --dry-run 演练）',
    input,
    render: (d: any) => service.renderMigrate(d),
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.migrate({ dryRun: ctx['dry-run'] === true, apply: ctx.apply === true });
  }
}
