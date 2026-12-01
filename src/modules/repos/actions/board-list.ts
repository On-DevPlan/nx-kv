// board.list —— 由 .tool/migrate-module.mjs 从 legacy 形态迁来（模板形态：一条 action 一个文件）。
//
// 契约（zod schema）就声明在本文件里——入参类型由基类泛型模板封装；本文件只做「声明 + 实现」，业务在服务层。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as boardsNs from '../boards.js';
import { renderBoardList as _renderBoardList } from '../cli/render.js';
const boards: any = boardsNs;
const renderBoardList: any = _renderBoardList;

/** board.list 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({

});

/**
 * 跨语言**视图**（不是 service 的返回结构）。
 *
 * 端侧只要四样：`id`（新建组任务写 frontmatter）、`key`（组队列的 group_key）、
 * `name`、以及成员仓库的 `key`（组任务新建时选落点）。文档集、队列/任务计数、
 * 组级 refs 都是面板专属，不往手机上传。
 *
 * 声明 output 的同时就把 `board.list` 写进了跨语言契约 —— 手机端再也不必
 * 绕开契约去读 `/api/boards` 的原始 JSON。
 */
const output = z.object({
  boards: z.array(
    z.object({
      id: z.string().describe('看板 id（新建组任务落库关联的就是它）'),
      key: z.string().describe('看板键（group/xxx）'),
      name: z.string().describe('看板名称'),
      desc: z.string().describe('一句话说明'),
      repos: z.array(
        z.object({
          key: z.string().describe('成员仓库键（github.com/owner/name）'),
          name: z.string().describe('成员显示名；本机未登记时取导入时的线索名'),
        })
      ).describe('成员仓库：在组里派活时挑一个落点项目'),
    })
  ),
});

export class BoardListAction extends ActionBase<typeof input> {
  @action({
    id: 'board.list',
    cli: ['board', 'list'],
    http: ['GET', '/api/boards'],
    summary: '看板清单：每个主题里有哪些仓库、各自的一句话描述',
    input,
    output,
    render: renderBoardList,
  })
  override async run(_ctx: ActionInput<this['_input']>) {

      return boards.listBoards();
  
  }
}
