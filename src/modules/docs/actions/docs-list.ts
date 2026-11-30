// docs.list —— 由 .tool/migrate-module.mjs 从 legacy 形态迁来（模板形态：一条 action 一个文件）。
//
// 契约（zod schema）就声明在本文件里——入参类型由基类泛型模板封装；本文件只做「声明 + 实现」，业务在服务层。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import { listDocs as _listDocs } from '../service.js';
import { renderList as _renderList } from '../render.js';
const listDocs: any = _listDocs;
const renderList: any = _renderList;

/** docs.list 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  external: z.boolean().optional().describe("附带外部绑定闭包内的文档与绑定清单"),
  // #218：分页（HTTP 上是 query，数字按字符串来 → coerce）
  offset: z.coerce.number().int().min(0).optional().describe('从第几条开始（0 起；默认 0）'),
  limit: z.coerce.number().int().min(1).max(500).optional().describe('本页最多几篇（缺省 = 全部；上限 500）'),
  q: z.string().optional().describe('关键词（名称/标题/描述/摘要），与前端检索同一口径'),
});

export class DocsListAction extends ActionBase<typeof input> {
  @action({
    id: 'docs.list',
    cli: ['docs', 'list'],
    http: ['GET', '/api/docs'],
    summary: '文档树索引（自有 + 可选外部；零副作用，双链解析的数据源）',
    input,
    render: renderList,
  })
  override async run(ctx: ActionInput<this['_input']>) {

      return listDocs(ctx);
  
  }
}
