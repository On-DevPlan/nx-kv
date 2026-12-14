import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as service from '../service.js';

const input = z.object({
  id: z.string().describe('外部插件 id / 包名 / 目录（plugin list 可查；绑到插件 package.json 声明的 git 仓库，不接受传地址）'),
});

export class PluginBindAction extends ActionBase<typeof input> {
  @action({
    id: 'plugin.bind',
    cli: ['plugin', 'bind'],
    http: ['POST', '/api/plugins/bind'],
    summary: '把来源不明的外部插件绑定到 git 仓库（地址取插件自己的 package.json 声明）：克隆到安装根并登记，之后跟随 git 更新',
    input,
    args: ['id'],
    render: (d: any) =>
      `已把外部插件「${d?.package || d?.id}」绑定到 git 仓库：${d?.url || ''}\n目录：${d?.dir || ''}\n原目录只注销登记不删除：${d?.from || ''}\n重启 nx-kv serve 后生效。`,
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.bindExternalPluginSource(ctx.id);
  }
}
