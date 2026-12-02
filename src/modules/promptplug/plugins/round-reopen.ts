// 轮次上下文 · 反馈轮（round.reopen）——验收反馈派生出的下一轮。
//
// 派生边有四种，**提示策略不能混用**：反馈轮的正文只写「这一轮要改什么」，
// 评论旁支与分支副本的正文都是完整需求（见 comment / fork 两段）。
// 一个 kind 一段：用户在设置页各自定制，互不影响（段 id 即模板存储 key）。
//
// 数据：seed 的 rounds 段（chainBrief 的一跳展开）+ task.seed。
// kind 取「直接来源」那条边的类型（reopen / comment / fork / move）——
// move 是同一轮换队列、正文与轮次都不变，不出段。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { taskShape } from './goal-shape.js';

const schema = z.strictObject({
  task: taskShape,
  rounds: z
    .looseObject({
      round: z.number().optional(),
      kind: z.string().optional().describe('本任务由哪种边派生：reopen / comment / fork / move'),
      parent: z
        .object({
          id: z.number(),
          round: z.number(),
          title: z.string(),
          summary: z.string(),
        })
        .nullable()
        .optional(),
      root: z.object({ id: z.number(), round: z.number(), title: z.string() }).nullable().optional(),
    })
    .optional()
    .nullable(),
});

const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if (and (gt task.round 1) (or (not rounds) (eq rounds.kind "reopen")))}}本轮是第 {{task.round}} 轮（由反馈派生）：正文只写这一轮要改什么，不是完整需求。
{{#if rounds.parent}}上一轮 #{{rounds.parent.id}}（第 {{rounds.parent.round}} 轮）标题：{{rounds.parent.title}}
{{/if}}{{#if rounds.parent.summary}}上一轮完成总结：{{rounds.parent.summary}}
{{/if}}{{#if rounds.root}}原始需求在 #{{rounds.root.id}}：{{rounds.root.title}}
{{/if}}需要更早的轮次或某轮的完整正文：nx-kv localtask chain --id {{task.id}}
{{/if}}`,
};

export class RoundReopenPlugin extends PromptPlugin<typeof schema> {
  readonly id = 'round.reopen';
  readonly order = 15;
  readonly group = 'get' as const;
  readonly tag = 'nx-kv.round.reopen';
  readonly label = '轮次上下文（反馈轮）';
  readonly dataSchema = schema;
  readonly templates = [BUILTIN];

  constructor(template = '') {
    super(template);
  }

  protected buildData() {
    return {} as never;
  }
}
