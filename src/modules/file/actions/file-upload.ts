// file.upload —— 由 .tool/migrate-module.mjs 从 legacy 形态迁来（模板形态：一条 action 一个文件）。
//
// 契约（zod schema）就声明在本文件里——入参类型由基类泛型模板封装；本文件只做「声明 + 实现」，业务在服务层。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as serviceNs from '../service.js';
const service: any = serviceNs;

/** file.upload 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  path: z.string().optional().describe("本机文件路径"),
  content: z.string().optional().describe("base64 内容（面板上传用，可为 data URL）"),
  name: z.string().optional().describe("文件名（content 上传时必填）"),
  contentType: z.string().optional().describe("覆盖 Content-Type（默认按扩展名猜）"),
});

/**
 * 跨语言**视图**：端侧贴图需要的几样。
 *
 * `localPath` / `localDir` 是**服务端那台机器**的路径，对手机毫无意义，故意不声明
 * （未声明的字段不进生成物）。`markdown` 是服务端拼好的嵌入片段 —— 端侧把它插进
 * 正文就完事，不必自己拼 `![](fileId)`。
 */
const output = z.object({
  fileId: z.string().describe('附件 id —— 正文里的 ![](id) 就是它'),
  name: z.string().describe('文件名'),
  size: z.int().describe('字节数'),
  contentType: z.string().describe('MIME 类型'),
  url: z.string().describe('同机访问路径（宿主预览/下载用）'),
  isImage: z.boolean().describe('是否图片（端侧据此决定插哪一段片段）'),
  markdown: z
    .object({
      image: z.string().describe('图片语法 `![名](id)`'),
      file: z.string().describe('链接语法 `[名](id)`'),
    })
    .describe('可直接插进正文的两种片段：按 isImage 取一段，端侧不必自己拼'),
});

export class FileUploadAction extends ActionBase<typeof input> {
  @action({
    id: 'file.upload',
    cli: ['file', 'upload'],
    http: ['POST', '/api/file'],
    summary: '上传附件到本机附件仓（不碰网；本地任务/文档贴图用）',
    input,
    output,
    render: (d: any) => service.renderUpload(d),
  })
  override async run(ctx: ActionInput<this['_input']>) {

      return service.uploadFileAction(ctx);
  
  }
}
