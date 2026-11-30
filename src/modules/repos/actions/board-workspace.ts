// board.workspace —— 把组导出成 VSCode 多根工作区（.code-workspace）。
//
// 面板：组分支头「更多 → 导出 VSCode 工作区…」，浏览器直接下载；
// CLI：`nx-kv board workspace <组> [--include-refs] > x.code-workspace`（输出即文件全文）。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as boardsNs from '../boards.js';
const boards: any = boardsNs;

/** board.workspace 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  id: z.string(),
  'include-refs': z.boolean().optional(),
});

export class BoardWorkspaceAction extends ActionBase<typeof input> {
  @action({
    id: 'board.workspace',
    cli: ['board', 'workspace'],
    http: ['GET', '/api/boards/:id/workspace'],
    summary: '把组导出成 VSCode 工作区文件（.code-workspace）；--include-refs 连参考仓库一起导出',
    args: ['id'],
    input,
    // 输出即文件全文（可直接 > xxx.code-workspace）
    render: (d: any) => String(d.content || ''),
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return boards.exportBoardWorkspace(ctx.id, { includeRefs: ctx['include-refs'] });
  }
}
