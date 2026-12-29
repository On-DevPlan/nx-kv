import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as service from '../service.js';

const input = z.object({
  id: z.string().describe('插件 id（plugin list 可查）'),
  hook: z.string().describe('hook UI 点位 key：sidebar:<id> / dock:<localId> / toolbar:<localId> / pretask:<localId>（plugin list --json 的 hooks 字段）'),
  visible: z.boolean().describe('true = 显示该点位，false = 隐藏'),
});

export class PluginSetHookAction extends ActionBase<typeof input> {
  @action({
    id: 'plugin.set-hook',
    cli: ['plugin', 'set-hook'],
    http: ['PATCH', '/api/plugins/hook'],
    summary: '按 hook UI 点位显示 / 隐藏（插件内部粒度开关：侧栏设置页 / 任务 dock / 工具栏动作 / 新建页入口）',
    input,
    render: (d: any) =>
      `${d?.visible ? '已显示' : '已隐藏'} hook：${d?.id} · ${d?.hook}（当前隐藏 ${(d?.hiddenHooks || []).length} 个）`,
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.setPluginHookVisible(ctx.id, ctx.hook, ctx.visible);
  }
}
