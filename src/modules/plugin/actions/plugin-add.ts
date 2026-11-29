import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import { addExternalPlugin } from '../install.js';

const input = z.object({
  source: z.string().describe('插件目录 / npm 包名（如 nx-kv-db）/ GitHub 地址（github:owner/repo 或 https://…）'),
  'no-build': z.boolean().optional().describe('目录 / git 来源缺 dist 时不自动安装依赖并构建'),
  noBuild: z.boolean().optional().describe('同 --no-build（驼峰写法）'),
});

export class PluginAddAction extends ActionBase<typeof input> {
  @action({
    id: 'plugin.add',
    cli: ['plugin', 'add'],
    http: null,
    summary: '安装并登记外部插件（本机目录 / npm 包 / GitHub 仓库）；只在本机 CLI 使用',
    input,
    args: ['source'],
    render: (d: any) =>
      d?.error
        ? `已登记外部插件「${d.package || d.dir}」，但加载失败：${d.error}\n重启 nx-kv serve 后可再试：nx-kv plugin list --json`
        : `已登记外部插件：${d.id ? `${d.id}（${d.package}）` : d.package}\n目录：${d.dir}\n重启 nx-kv serve / 刷新面板后生效。`,
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return addExternalPlugin(ctx.source, { noBuild: ctx.noBuild ?? ctx['no-build'] });
  }
}
