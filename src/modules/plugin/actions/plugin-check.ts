import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as service from '../service.js';

const input = z.object({
  force: z.boolean().optional().describe('忽略 5 分钟内的缓存，强制重新查 npm'),
});

export class PluginCheckAction extends ActionBase<typeof input> {
  @action({
    id: 'plugin.check',
    cli: ['plugin', 'check'],
    http: ['POST', '/api/plugins/check'],
    summary: '检查外部插件的 npm 来源并登记（包名 + 远端版本）；内置插件不查',
    input,
    render: (d: any) => {
      const rows = Array.isArray(d) ? d : [];
      if (!rows.length) return '没有外部插件需要检查';
      const lines = [`检查外部插件 ${rows.length} 个`];
      for (const r of rows) {
        lines.push(
          `  ${r.id || r.package}  ${r.npm ? `npm:${r.npm.package} 远端 v${r.npm.version}${r.registered ? '（已登记）' : '（未登记，仅本次结果）'}` : `! ${r.error || '未知'}`}`,
        );
      }
      return lines.join('\n');
    },
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.checkExternalPlugins({ force: !!ctx.force });
  }
}
