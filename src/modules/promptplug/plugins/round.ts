// 轮次上下文：**一个段**，按派生 kind 在模板内分支（feedback / comment / fork）。
// move 已退出词表（v28 搬队列改原地换归属、不写边），未知 kind fail-closed 整段不出。
//
// 三种 kind 只是同一份 chainBrief 数据的三种写法：分支下面那段「完成总结 → 原文 → 任务树」对三种全共享，
// 所以变量只声明一次、只渲染一次。拆成三段的代价是同一形状被三份 schema 描述，字段域随之漂移
// （见 docs/decisions/2026-12-03-round-single-segment.md）。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { taskShape } from './goal-shape.js';

const schema = z.strictObject({
  task: taskShape,
  rounds: z
    .looseObject({
      round: z.number().optional().describe('第几轮（原始任务 = 1）'),
      kind: z.string().optional().describe('直接来源边类型：feedback / comment / fork'),
      parent: z
        .object({
          id: z.number(),
          round: z.number().optional().describe('直接来源任务是第几轮'),
          title: z.string(),
          summary: z.string().optional().describe('直接来源任务的完成总结'),
          text: z.string().optional().describe('直接来源任务正文原文'),
        })
        .nullable()
        .optional(),
      root: z
        .object({ id: z.number(), round: z.number().optional(), title: z.string() })
        .nullable()
        .optional(),
    })
    .optional()
    .nullable(),
});

const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if (gt task.round 1)}}{{#if (or (not rounds) (eq rounds.kind "feedback"))}}本轮是第 {{task.round}} 轮（由反馈派生）：正文只写这一轮要改什么，不是完整需求。
{{else if (eq rounds.kind "comment")}}{{#if rounds.parent}}本条是任务 #{{rounds.parent.id}}「{{rounds.parent.title}}」的第 {{task.round}} 楼评论旁支：正文只写本条意见，不是父任务的完整需求。父任务仍在独立推进——你只处理这条批注，不要把父任务的活重做一遍；意见针对正文里「> 锚定：」引用的那段原文。完成总结写这条旁支的结论，不会回写父任务。
{{/if}}{{else if (eq rounds.kind "fork")}}{{#if rounds.parent}}本条是任务 #{{rounds.parent.id}}「{{rounds.parent.title}}」的第 {{task.round}} 楼分支副本：正文就是那份任务的完整需求，直接执行即可。它与父任务并行推进、互不取代（父任务由别人继续做），不必等父任务。
{{/if}}{{/if}}{{#if (and rounds.parent (or (eq rounds.kind "feedback") (eq rounds.kind "comment") (eq rounds.kind "fork")))}}{{#if rounds.parent.summary}}直接来源任务 #{{rounds.parent.id}} 的完成总结：{{rounds.parent.summary}}
{{/if}}{{#if (eq rounds.kind "fork")}}链上其他节点：nx-kv localtask chain --id {{task.id}}
{{else}}{{#if rounds.parent.text}}直接来源任务 #{{rounds.parent.id}}{{#if rounds.parent.round}}（第 {{rounds.parent.round}} 轮）{{else}} {{/if}}正文原文（已内联，不用再查）：
—— 原文 · 开始 ——
{{rounds.parent.text}}
—— 原文 · 结束 ——
{{else}}直接来源任务 #{{rounds.parent.id}} 的正文读不到：nx-kv localtask show --id {{rounds.parent.id}}
{{/if}}{{/if}}任务树：{{#if rounds.root}}#{{rounds.root.id}}《{{rounds.root.title}}》 → {{/if}}#{{rounds.parent.id}}《{{rounds.parent.title}}》 → #{{task.id}}（本轮）
{{/if}}{{#if (not rounds)}}上一轮的正文没有随交付带上：nx-kv localtask chain --id {{task.id}}
{{/if}}{{/if}}`,
};

export class RoundPlugin extends PromptPlugin<typeof schema> {
  readonly id = 'round';
  readonly order = 15;
  readonly group = 'get' as const;
  readonly tag = 'nx-kv.round';
  readonly label = '轮次上下文（反馈轮 / 评论旁支 / 分支副本）';
  readonly dataSchema = schema;
  readonly templates = [BUILTIN];

  constructor(template = '') {
    super(template);
  }

  protected buildData() {
    return {} as never;
  }
}
