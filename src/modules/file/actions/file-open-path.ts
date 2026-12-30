// file.openPath —— 按本机路径打开系统文件资源管理器。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as serviceNs from '../service.js';
const service: any = serviceNs;

/** file.openPath 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  path: z.string().describe('本机路径或 file:// 协议地址'),
});

export class FileOpenPathAction extends ActionBase<typeof input> {
  @action({
    id: 'file.openPath',
    cli: ['file', 'open-path'],
    http: ['POST', '/api/file/open-path'],
    summary: '在系统文件资源管理器中打开本机路径',
    args: ['path'],
    input,
    render: (d: any) => `已打开: ${d.opened}`,
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.openLocalPath(ctx.path);
  }
}
