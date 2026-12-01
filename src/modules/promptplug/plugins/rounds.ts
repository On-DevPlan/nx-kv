// rounds 段（order 15 / get 链，紧跟 context）：本轮是第几轮 + 历史去哪查。
//
// 为什么需要这一段：反馈派生的正文只写**这一轮要改什么**（标题行 + 反馈正文），
// 原始需求与历轮总结不复制进来——它们在库里各有归属（原始任务行、各轮的
// `tasks.feedback`、边的 `note`）。正文因此干净，但 agent 得知道两件事：
//   ① 自己现在是第几轮（否则把「再确认一下」当成完整需求）；
//   ② 想知道需求全文 / 上轮做到哪，该用哪条命令查，而不是靠猜。
//
// 只读 seed（`{{task.round}}` / `{{task.id}}`），不取数：与 ack 段同一形态，
// buildData() 返回空对象即可。第 1 轮（原始任务）不出段——那时正文就是需求本身。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { taskShape } from './goal-shape.js';

const schema = z.strictObject({ task: taskShape });

const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if (gt task.round 1)}}本轮是第 {{task.round}} 轮（由反馈派生）：正文只写了这一轮要改什么，原始需求与历轮总结不在正文里。需要时自查：nx-kv localtask chain --id {{task.id}}（整条链的轮次与来源），或 nx-kv localtask show --id <上一轮号> --key <队列 key>。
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
