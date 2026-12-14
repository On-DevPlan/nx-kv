import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as service from '../service.js';

const input = z.object({
  id: z.string().describe('外部插件 id / 包名 / 目录（plugin list 可查；按插件的更新通道走 npm 或 git）'),
});

export class PluginUpdateAction extends ActionBase<typeof input> {
  @action({
    id: 'plugin.update',
    cli: ['plugin', 'update'],
    http: ['POST', '/api/plugins/update'],
    summary: '把一个外部插件更新到最新（npm 通道重装最新版；git 通道 pull --ff-only 并重建；来源不明的拒绝）',
    input,
    args: ['id'],
    render: (d: any) => {
      const rev = `v${d?.from || '?'} → v${d?.to || '?'}`;
      const how = d?.channel === 'git' ? `git 拉取并重建（${rev}）` : `npm 重装（${rev}）`;
      return `已更新外部插件：${d?.id || d?.package}  ${how}\n目录：${d?.dir}\n重启 nx-kv serve 后新版本才生效。`;
    },
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.updateExternalPlugin(ctx.id);
  }
}
