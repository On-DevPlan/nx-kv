import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as service from '../service.js';

const input = z.object({
  id: z.string().describe('外部插件 id / 包名 / 目录（plugin list 可查）'),
  purge: z.boolean().optional().describe('同时删除安装目录（只允许 $NX_KV_HOME/plugins 下的目录，根外会报错）'),
  safe: z.boolean().optional().describe('面板卸载用：安装根之内才删目录，根外只注销登记'),
});

export class PluginRemoveAction extends ActionBase<typeof input> {
  @action({
    id: 'plugin.remove',
    cli: ['plugin', 'remove'],
    http: ['POST', '/api/plugins/remove'],
    summary: '卸载外部插件登记（--purge 同时删除安装目录；--safe 根外只注销）；内置插件不受影响',
    input,
    args: ['id'],
    render: (d: any) => {
      const rows = Array.isArray(d?.removed) ? d.removed : [];
      const purged = Array.isArray(d?.purged) ? d.purged : [];
      return `已移除外部插件登记：${rows.map((r: any) => r.package || r.dir).join(', ') || '无'}` +
        (purged.length ? `\n已删除安装目录：${purged.join(', ')}` : '') +
        '\n刷新面板 / 重启 nx-kv serve 后完全生效。';
    },
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.removeExternalPlugin(ctx.id, { purge: ctx.safe ? 'auto' : !!ctx.purge });
  }}
