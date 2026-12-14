import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as service from '../service.js';

const input = z.object({
  force: z.boolean().optional().describe('忽略 5 分钟内的缓存，强制重新查 npm / git 远端'),
});

export class PluginCheckAction extends ActionBase<typeof input> {
  @action({
    id: 'plugin.check',
    cli: ['plugin', 'check'],
    http: ['POST', '/api/plugins/check'],
    summary: '检查外部插件的更新来源：npm 通道查 npm 并登记，git 通道比对远端分支，来源不明的只读探测；内置插件不查',
    input,
    render: (d: any) => {
      const rows = Array.isArray(d) ? d : [];
      if (!rows.length) return '没有外部插件需要检查';
      const lines = [`检查外部插件 ${rows.length} 个`];
      for (const r of rows) {
        const name = r.id || r.package;
        if (r.channel === 'git') {
          const g = r.git;
          lines.push(
            g && g.remoteHead
              ? `  ${name}  git:${g.url} ${g.branch}  本机 ${String(g.head).slice(0, 7)}  远端 ${String(g.remoteHead).slice(0, 7)}${g.remoteHead === g.head ? '（已对齐）' : '（与远端不一致）'}`
              : `  ${name}  ! ${r.error || '未知'}`,
          );
          continue;
        }
        const note = r.channel === 'unknown' ? '（来源不明，仅本次结果）' : '';
        lines.push(
          r.npm
            ? `  ${name}  npm:${r.npm.package} 远端 v${r.npm.version}${r.registered ? '（已登记）' : note}`
            : `  ${name}  ! ${r.error || '未知'}`,
        );
      }
      return lines.join('\n');
    },
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.checkExternalPlugins({ force: !!ctx.force });
  }
}
