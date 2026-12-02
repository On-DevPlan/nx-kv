// 轮次上下文 · 分支副本（round.fork）——复制父正文另起的一条并行任务。
//
// 与反馈轮的差异：正文是父任务的**逐字副本**（完整需求，不是「只写这一轮」），
// 且父子互不取代、并行推进——本段说明「这条是副本、直接执行、别等父任务」。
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
  text: `{{#if (eq rounds.kind "fork")}}{{#if rounds.parent}}本条是任务 #{{rounds.parent.id}}「{{rounds.parent.title}}」的第 {{task.round}} 楼分支副本：正文就是那份任务的完整需求，直接执行即可。它与父任务并行推进、互不取代（父任务由别人继续做），不必等父任务。父任务与链上其他节点：nx-kv localtask chain --id {{task.id}}
{{/if}}{{/if}}`,
};

export class RoundForkPlugin extends PromptPlugin<typeof schema> {
  readonly id = 'round.fork';
  readonly order = 17;
  readonly group = 'get' as const;
  readonly tag = 'nx-kv.round.fork';
  readonly label = '轮次上下文（分支副本）';
  readonly dataSchema = schema;
  readonly templates = [BUILTIN];

  constructor(template = '') {
    super(template);
  }

  protected buildData() {
    return {} as never;
  }
}
