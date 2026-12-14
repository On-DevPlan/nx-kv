import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as service from '../service.js';

const input = z.object({
  id: z.string().describe('外部插件 id / 包名 / 目录（plugin list 可查；只认 npm 安装的插件）'),
});

export class PluginUpdateAction extends ActionBase<typeof input> {
  @action({
    id: 'plugin.update',
    cli: ['plugin', 'update'],
    http: ['POST', '/api/plugins/update'],
    summary: '从 npm 更新一个已登记的外部插件到最新版（包名取登记里的 npm 来源）',
    input,
    args: ['id'],
    render: (d: any) =>
      `已更新外部插件：${d?.id || d?.package}  v${d?.from || '?'} → v${d?.to || '?'}\n目录：${d?.dir}\n重启 nx-kv serve 后新版本才生效。`,
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.updateExternalPlugin(ctx.id);
  }
}
