// system.backup —— 库备份（VACUUM INTO）。
//
// 存储维护能力归入 system 域，CLI 不暴露 db 级别命令；业务实现在 system/service.ts。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as serviceNs from '../service.js';
const service: any = serviceNs;

const input = z.object({
  dir: z.string().optional().describe('备份目录（缺省 ~/.nx-kv/backups/）'),
  keep: z.number().default(5).describe('保留最近几份（0 = 不清理）'),
});

export class SystemBackupAction extends ActionBase<typeof input> {
  @action({
    id: 'system.backup',
    cli: ['system', 'backup'],
    http: null,
    summary: 'VACUUM INTO 备份（WAL 下不能直接 copy .db；保留最近 5 份）',
    input,
    render: (d: any) => service.renderBackup(d),
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.backup({ dir: ctx.dir, keep: ctx.keep });
  }
}
