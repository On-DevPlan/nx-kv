// localtask.feedback —— 由 .tool/migrate-module.mjs 从 legacy 形态迁来（模板形态：一条 action 一个文件）。
//
// 契约（zod schema）就声明在本文件里——入参类型由基类泛型模板封装；本文件只做「声明 + 实现」，业务在服务层。
// v27 前叫 localtask.reopen（2026-12-03 更名，见 docs/decisions/versions/2026-12-03-v27.md）。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import { feedbackView } from '../ui/contract-views.js';

/** localtask.feedback 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  id: z.number().describe("任务编号"),
  cwd: z.string().optional(),
  key: z.string().optional(),
  text: z.string().optional().describe("下一轮任务正文（纯 Markdown；归属在库内关联，正文不带任何头部）；不给则继承旧正文，只带 --feedback 时追加轮次 callout（[!NOTE] 完成总结 + [!WARNING] 验收反馈）"),
  kind: z.string().optional().describe("feedback（验收反馈，默认）或 comment（划选评论）"),
  quote: z.string().optional().describe("划选原文（comment 时）"),
  anchor: z.any().optional().describe("划选锚（comment 时）：{blockId,range,quote}，落进派生任务 ext.ext_anchor，面板「定位」跳转用；结构见 src/shared/blocks/anchor.ts"),
  feedback: z.string().optional().describe("用户反馈原文；派生出的新任务正文会追加 [!WARNING] 验收反馈 callout（base = 服务端最新正文，防连续评论丢内容）"),
  feedbackHeading: z.string().optional().describe("反馈段形态：comment=旧段名 ## 反馈修改（不进轮次）；feedback=轮次 callout（[!NOTE] 完成总结 + [!WARNING] 验收反馈，标题含轮次号）"),
  feedbackBold: z.boolean().optional().describe("追加的反馈是否逐行加粗（缺省 comment=false / feedback=true）"),
  // #197：归属改由显式参数给出（不再改正文 frontmatter）
  project: z.string().optional().describe("改归属项目（仓库 key / 名称 / 路径）——派生出的新任务落该仓库队列"),
  board: z.string().optional().describe("改归属组（组 id / key / 名称）"),
  // #177：附件必须声明在契约里——zod 默认剥掉未声明键，派生任务上会一条附件边都不剩。
  // 用 z.any()（同 anchor）：CLI 的数组参数按逗号切分，对象数组只能以 JSON 串传入；
  // 形状由服务层 prepareAttachments 收口（非法 id 直接跳过，不抛）。
  attachments: z
    .any()
    .optional()
    .describe("本轮反馈 / 评论随附的附件：数组 [{id,name?,type?,size?,url?}]（CLI 传 JSON 串、HTTP 传数组）；挂到派生任务附件区（role=attach），不写进正文"),
});

export class LocaltaskFeedbackAction extends ActionBase<typeof input> {
  @action({
    id: 'localtask.feedback',
    cli: ['localtask', 'feedback'],
    http: ['POST', '/api/localtasks/feedback'],
    summary: '按反馈派生下一轮（验收反馈 / 重做 / 评论）：新任务新编号、pending 立即可领；旧任务 done 保持 done（claimed/pending → cancelled），链记在 task_links',
    input,
    output: feedbackView,
    render: (d: any) =>
      `已派生 #${d.id} @ ${d.name}（← #${d.parentId}${d.before?.completedAt ? ' 已完成' : ''}）` +
      (d.moved && d.movedFrom ? `；已改归属项目，原 ${d.movedFrom.name} #${d.movedFrom.id}` : ''),
  })
  override async run(ctx: ActionInput<this['_input']>) {

        // 反馈派生也可能带着改过的归属（--text 的 frontmatter.project 变了）→ 同样搬家
        const { feedbackTask } = await (import('../lifecycle/update.js') as any);
        return feedbackTask({
          id: ctx.id,
          cwd: ctx.cwd,
          key: ctx.key,
          text: ctx.text,
          kind: ctx.kind,
          project: ctx.project,
          board: ctx.board,
          quote: ctx.quote,
          anchor: ctx.anchor,
          feedback: ctx.feedback,
          feedbackHeading: ctx.feedbackHeading,
          feedbackBold: ctx.feedbackBold,
          // 声明在契约里才能走到这里（见 input.attachments）；服务层落成新任务的附件边。
          attachments: ctx.attachments,
        });

  }
}
