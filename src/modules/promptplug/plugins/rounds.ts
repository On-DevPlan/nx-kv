// rounds 段（order 15 / get 链，紧跟 context）：本轮是第几轮 + 上一轮做到哪 + 根需求在哪。
//
// 为什么需要这一段：反馈派生的正文只写**这一轮要改什么**（标题行 + 反馈正文），
// 原始需求与历轮总结不复制进来——它们在库里各有归属（原始任务行、各轮的
// `tasks.feedback`）。正文因此干净，但 agent 得知道三件事：
//   ① 自己现在是第几轮（否则把「再确认一下」当成完整需求）；
//   ② 上一轮做到哪（否则会重复做已经做过的，或推翻已确认的结论）；
//   ③ 原始需求在哪条任务上（否则改着改着偏离最初目标）。
//
// **一跳展开**（2026-12-01）：②③ 直接给内容，不再只给命令。seed 的 `rounds`
// 来自 `chainBrief`（只读一跳：父轮标题 + 父轮完成总结 + 根任务标题）。
// 成本是 O(1) 的——父任务正文本身也只有「标题 + 它那轮反馈」两块，不随轮次增长；
// 而「agent 每次反馈多跑一次 chain/show」是每次都要付的。更早的轮次仍要自查。
//
// 读 seed（`{{task.*}}` / `{{rounds.*}}`），不取数：与 ack 段同一形态，
// buildData() 返回空对象即可。第 1 轮（原始任务）不出段——那时正文就是需求本身。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { taskShape } from './goal-shape.js';

/** 一跳展开的轮次上下文（chainBrief 的出站形状）。 */
const roundCtxShape = z
  .looseObject({
    round: z.number().describe('本轮是第几轮'),
    parent: z
      .object({
        id: z.number().describe('上一轮任务号'),
        round: z.number().describe('上一轮是第几轮'),
        title: z.string().describe('上一轮任务标题'),
        summary: z.string().describe('上一轮完成总结（可能为空）'),
      })
      .nullable()
      .optional()
      .describe('上一轮（读不到为 null）'),
    root: z
      .object({ id: z.number(), round: z.number(), title: z.string() })
      .nullable()
      .optional()
      .describe('链根（原始需求所在任务）'),
  })
  .optional()
  .nullable()
  .describe('轮次上下文（seed，宿主传入；第 1 轮为 null）');

const schema = z.strictObject({ task: taskShape, rounds: roundCtxShape });

// 模板保持「缺什么就不说」：parent / summary / root 任一项缺失都不会留下空标签。
// 命令指引留最后一行——只有想看更早的轮次才需要它。
const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if (gt task.round 1)}}本轮是第 {{task.round}} 轮（由反馈派生）：正文只写这一轮要改什么，不是完整需求。
{{#if rounds.parent}}上一轮 #{{rounds.parent.id}}（第 {{rounds.parent.round}} 轮）标题：{{rounds.parent.title}}
{{/if}}{{#if rounds.parent.summary}}上一轮完成总结：{{rounds.parent.summary}}
{{/if}}{{#if rounds.root}}原始需求在 #{{rounds.root.id}}：{{rounds.root.title}}
{{/if}}需要更早的轮次或某轮的完整正文：nx-kv localtask chain --id {{task.id}}
{{/if}}`,
};

export class RoundsPlugin extends PromptPlugin<typeof schema> {
  readonly id = 'rounds';
  readonly order = 15;
  readonly group = 'get' as const;
  readonly tag = 'nx-kv.rounds';
  readonly label = '轮次上下文';
  readonly dataSchema = schema;
  readonly templates = [BUILTIN];

  constructor(template = '') {
    super(template);
  }

  protected buildData() {
    return {} as never;
  }
}
