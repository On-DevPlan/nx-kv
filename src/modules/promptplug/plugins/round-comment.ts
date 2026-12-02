// 轮次上下文 · 评论旁支（round.comment）——划选评论派生出的并行任务。
//
// 与反馈轮的关键差异（**不能共用一套文案**）：
//   · 正文 = 父任务完整上下文 + 末尾「## 反馈修改」段（本条意见，含「> 锚定：」引用），
//     **是完整需求**——不是「只写这一轮」；
//   · 父任务照旧活着（不取代），与本条并行推进——agent 要处理的是这条批注，
//     把父任务的活重做一遍是本段要防的头号跑偏。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { taskShape } from './goal-shape.js';

const schema = z.strictObject({
  task: taskShape,
  rounds: z
    .looseObject({
      kind: z.string().optional().describe('本任务由哪种边派生：reopen / comment / fork / move'),
      parent: z.object({ id: z.number(), title: z.string() }).nullable().optional(),
    })
    .optional()
    .nullable(),
});

const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if (eq rounds.kind "comment")}}{{#if rounds.parent}}本条是任务 #{{rounds.parent.id}}「{{rounds.parent.title}}」的第 {{task.round}} 楼评论旁支：正文只写本条意见，父任务正文没有复制过来（原文在 #{{rounds.parent.id}} 那里，要读跑 nx-kv localtask show --id {{rounds.parent.id}}）。父任务仍在独立推进——你只处理这条批注，不要把父任务的活重做一遍；意见针对正文里「> 锚定：」引用的那段原文。完成总结写这条旁支的结论，不会回写父任务。父任务与链上其他节点：nx-kv localtask chain --id {{task.id}}
{{/if}}{{/if}}`,
};

export class RoundCommentPlugin extends PromptPlugin<typeof schema> {
  readonly id = 'round.comment';
  readonly order = 16;
  readonly group = 'get' as const;
  readonly tag = 'nx-kv.round.comment';
  readonly label = '轮次上下文（评论旁支）';
  readonly dataSchema = schema;
  readonly templates = [BUILTIN];

  constructor(template = '') {
    super(template);
  }

  protected buildData() {
    return {} as never;
  }
}
