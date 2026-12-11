// plugin.toolbar —— 插件工具区动作声明（工具区「更多」菜单里的一项）。
//
// 只返回「插件声明了什么」：宿主唯一键 / 所属插件 / 文案 / 图标 / 出现的工具区 / rpc 方法。
// 前端把它并进工具区模块表，菜单点击时回宿主调插件的 rpc。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import { listToolbarActions } from '../toolbar.js';

const input = z.object({
  topic: z.string().optional().describe('主题 key（插件上下文；声明与页面无关，缺省即可）'),
  group: z.string().optional().describe('组 key'),
  repo: z.string().optional().describe('仓库 key'),
});

export class PluginToolbarAction extends ActionBase<typeof input> {
  @action({
    id: 'plugin.toolbar',
    cli: ['plugin', 'toolbar'],
    http: ['GET', '/api/plugins/toolbar'],
    summary: '列出插件注册的工具区动作（工具区「更多」菜单项 / 编排里的一项）',
    input,
    render: (d: any) => {
      const rows = Array.isArray(d?.actions) ? d.actions : [];
      const lines = [`工具区动作 ${rows.length} 个`];
      for (const a of rows) {
        lines.push(`  · [${a.pluginId}] ${a.label}  (${a.id})  scope ${(a.scopes || []).join('/')}  rpc ${a.rpc}`);
      }
      for (const w of d?.warnings || []) lines.push(`  ! ${w}`);
      return lines.join('\n');
    },
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return listToolbarActions({
      topicKey: ctx.topic,
      groupKey: ctx.group,
      repoKey: ctx.repo,
    });
  }
}
