// 轮次上下文：**一个段**，按派生 kind 在模板内分支（feedback / comment / fork）。
// move 已退出词表（v28 搬队列改原地换归属、不写边），未知 kind fail-closed 整段不出。
//
// 三种 kind 只是同一份 chainBrief 数据的三种写法：分支下面那段「完成总结 → 原文 → 任务树」对三种全共享，
// 所以变量只声明一次、只渲染一次。拆成三段的代价是同一形状被三份 schema 描述，字段域随之漂移
// （见 docs/decisions/2026-12-03-round-single-segment.md）。
//
// 原文板块 = **整条祖先链**（root → parent 正序，不含本轮）每一轮的正文全文逐轮内联，
// agent 拿到的是「除本轮外的完整原文」；chain 缺失给单条 show 自查，不编内容。
// 每轮一个 `<round>` XML 块（正文 `<round.text>` + 该轮附件摘要 `<round.attachments>` +
// 做完后的总结 `<round.ack>`）——内层标签带 `round.` 前缀，一眼看出属于哪一轮、哪一块。
// 见 docs/decisions/2026-12-05-round-xml-blocks.md；ack 只留首尾各 10 字（`ellipsis`），
// 它是「上一轮做到哪」的定位信息、不是要复用的正文，见 docs/decisions/2026-12-13-ack-ellipsis.md。
// 正文一律说人话（不写「派生 / 旁支 / 副本 / 链尖」这类内部词），见 docs/decisions/2026-12-13-round-plain-text.md。
//
// 任务树板块 = **整棵谱系树**（rootText，root 为根、含所有旁支、● 标本轮），
// 任务数据本身就是树；没带 rootText 就给自查命令，**不退回线性链**——
// 把树压成「root → parent → 本轮」会伪装成全貌，比不给更误导。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';

// round 段只关心「任务号 + 第几轮」：正文不该内联进轮次上下文（原文链才有正文），
// 所以不复用共享 taskShape（那边带 task.text，只会把变量目录撑大）。
const roundTaskShape = z
  .looseObject({
    id: z.number().describe('任务号'),
    round: z.number().optional().describe('第几轮（最初的任务 = 1，每提一次反馈 +1）'),
  })
  .optional()
  .nullable()
  .describe('当前任务（seed，宿主传入）');

const schema = z.strictObject({
  task: roundTaskShape,
  rounds: z
    .looseObject({
      kind: z.string().optional().describe('这一轮是怎么来的：feedback（上一轮反馈改出来）/ comment（对某条任务的评论）/ fork（某条任务的副本）'),
      parent: z
        .object({
          id: z.number(),
          title: z.string(),
          summary: z.string().optional().describe('上一轮做完后的总结'),
        })
        .nullable()
        .optional(),
      root: z
        .object({
          id: z.number(),
          round: z.number().optional(),
          title: z.string(),
          kind: z.string().optional().describe('这个节点是怎么来的（根节点为空）'),
          current: z.boolean().optional().describe('是不是当前这一轮'),
          // 递归的同形状子树：schema-bridge 只展开一层就停在 any，运行时塞整棵树不受影响。
          children: z.array(z.any()).optional().describe('子节点（同形状递归）'),
        })
        .nullable()
        .optional()
        .describe('以最初需求为根的整棵任务树（含所有并行的分支，current 标本轮）'),
      rootText: z.string().optional().describe('任务树的缩进文本，模板直接输出'),
      chain: z
        .array(
          z.object({
            id: z.number(),
            // 字段名叫 turnNo 而非 round：round 是内置 helper 名，裸写 {{round}} 会被当函数调用出 NaN。
            turnNo: z.number().optional().describe('该轮是第几轮'),
            text: z.string().describe('该轮正文原文'),
            summary: z.string().optional().describe('该轮做完后的总结（ack）；没有则整块不出'),
            attachLine: z
              .string()
              .optional()
              .describe('该轮附件摘要行（服务端已渲染成一句；无附件为空串，整块不出）'),
          }),
        )
        .optional()
        .describe('从最初需求到上一轮的完整原文（按轮次从旧到新，不含本轮）'),
    })
    .optional()
    .nullable(),
});

const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if (gt task.round 1)}}{{#if (or (not rounds) (eq rounds.kind "feedback"))}}这一轮是第 {{task.round}} 轮，由上一轮的反馈改出来。正文只写这一轮要改什么，不用重复最初的需求。
{{else if (eq rounds.kind "comment")}}{{#if rounds.parent}}这一条是对任务 #{{rounds.parent.id}}「{{rounds.parent.title}}」提的评论，和原任务分开走、互不影响。只处理这条评论说的事，不用把原任务的活重做一遍；评论针对的是正文里「> 锚定：」引用的那段原文。完成总结只写这条评论的结论，不会写回原任务。
{{/if}}{{else if (eq rounds.kind "fork")}}{{#if rounds.parent}}这一条是任务 #{{rounds.parent.id}}「{{rounds.parent.title}}」的副本，正文就是那份任务的完整需求，直接做即可。它和原任务各做各的、互不替代（原任务有别人继续做），不用等它。
{{/if}}{{/if}}{{#if (and rounds.parent (or (eq rounds.kind "feedback") (eq rounds.kind "comment") (eq rounds.kind "fork")))}}{{#if (eq rounds.kind "fork")}}{{#if rounds.parent.summary}}任务 #{{rounds.parent.id}} 做完后的总结（只留首尾各 10 字，全文跑 nx-kv localtask chain --id {{task.id}}）：{{ellipsis rounds.parent.summary}}
{{/if}}任务链上还有哪些节点：nx-kv localtask chain --id {{task.id}}
{{else}}{{#if rounds.chain}}从最初需求到上一轮的原文（都在下面，按轮次从旧到新，不用再查）。每轮结尾的 ack 是那一轮做完后的总结，只留首尾各 10 字，要看全文跑 nx-kv localtask chain --id {{task.id}}：
{{#each rounds.chain}}
<round turn="{{turnNo}}" task="#{{id}}">
{{xmlBlock "round.text" text}}
{{#if attachLine}}{{xmlBlock "round.attachments" attachLine}}
{{/if}}{{xmlBlock "round.ack" (ellipsis summary)}}
</round>
{{/each}}{{else}}{{#if rounds.parent.summary}}任务 #{{rounds.parent.id}} 做完后的总结（只留首尾各 10 字，全文跑 nx-kv localtask chain --id {{task.id}}）：{{ellipsis rounds.parent.summary}}
{{/if}}上一轮（任务 #{{rounds.parent.id}}）的原文没有随交付带上：nx-kv localtask show --id {{rounds.parent.id}}
{{/if}}{{/if}}{{#if rounds.rootText}}{{xmlBlock "task-tree" rounds.rootText}}{{else}}任务树没有随交付带上：nx-kv localtask chain --id {{task.id}}{{/if}}
{{/if}}{{#if (not rounds)}}上一轮的原文没有随交付带上：nx-kv localtask chain --id {{task.id}}
{{/if}}{{/if}}`,
};

export class RoundPlugin extends PromptPlugin<typeof schema> {
  readonly id = 'round';
  readonly order = 15;
  readonly group = 'get' as const;
  readonly tag = 'nx-kv.round';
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
