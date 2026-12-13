// 轮次上下文：**一个段**，按派生 kind 在模板内分支（feedback / comment / fork）。
// move 已退出词表（v28 搬队列改原地换归属、不写边），未知 kind fail-closed 整段不出。
//
// 三种 kind 只是同一份 chainBrief 数据的三种写法：分支下面那段「完成总结 → 原文 → 任务树」对三种全共享，
// 所以变量只声明一次、只渲染一次。拆成三段的代价是同一形状被三份 schema 描述，字段域随之漂移
// （见 docs/decisions/2026-12-03-round-single-segment.md）。
//
// 原文板块 = **整条祖先链**（root → parent 正序，不含本轮）每一轮的正文全文逐轮内联，
// agent 拿到的是「除本轮外的完整原文」；chain 缺失给单条 show 自查，不编内容。
// 每轮一个 `<round>` XML 块（正文 `<text>` + 该轮附件摘要 `<attachments>` + AI 回填的 `<ack>`），
// 见 docs/decisions/2026-12-05-round-xml-blocks.md；ack 只留首尾各 10 字（`ellipsis`），
// 它是「上一轮做到哪」的定位信息、不是要复用的正文，见 docs/decisions/2026-12-13-ack-ellipsis.md。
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
    round: z.number().optional().describe('第几轮（原始任务 = 1，每次反馈派生 +1）'),
  })
  .optional()
  .nullable()
  .describe('当前任务（seed，宿主传入）');

const schema = z.strictObject({
  task: roundTaskShape,
  rounds: z
    .looseObject({
      kind: z.string().optional().describe('直接来源边类型：feedback / comment / fork'),
      parent: z
        .object({
          id: z.number(),
          title: z.string(),
          summary: z.string().optional().describe('直接来源任务的完成总结'),
        })
        .nullable()
        .optional(),
      root: z
        .object({
          id: z.number(),
          round: z.number().optional(),
          title: z.string(),
          kind: z.string().optional().describe('到达本节点的派生边类型（根节点为空）'),
          current: z.boolean().optional().describe('本轮任务标记'),
          // 递归的同形状子树：schema-bridge 只展开一层就停在 any，运行时塞整棵树不受影响。
          children: z.array(z.any()).optional().describe('子节点（同形状递归）'),
        })
        .nullable()
        .optional()
        .describe('以最初需求为根的整棵谱系树（含所有旁支后代，current 标本轮）'),
      rootText: z.string().optional().describe('root 谱系树的缩进文本，模板直接输出'),
      chain: z
        .array(
          z.object({
            id: z.number(),
            // 字段名叫 turnNo 而非 round：round 是内置 helper 名，裸写 {{round}} 会被当函数调用出 NaN。
            turnNo: z.number().optional().describe('该轮是第几轮'),
            text: z.string().describe('该轮正文原文'),
            summary: z.string().optional().describe('该轮 AI 回填的完成总结（ack）；没有则整块不出'),
            attachLine: z
              .string()
              .optional()
              .describe('该轮附件摘要行（服务端已渲染成一句；无附件为空串，整块不出）'),
          }),
        )
        .optional()
        .describe('从 root 到 parent 正序的完整原文链（不含本轮）'),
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
{{/if}}{{/if}}{{#if (and rounds.parent (or (eq rounds.kind "feedback") (eq rounds.kind "comment") (eq rounds.kind "fork")))}}{{#if (eq rounds.kind "fork")}}{{#if rounds.parent.summary}}直接来源任务 #{{rounds.parent.id}} 的完成总结（首尾各 10 字，全文：nx-kv localtask chain --id {{task.id}}）：{{ellipsis rounds.parent.summary}}
{{/if}}链上其他节点：nx-kv localtask chain --id {{task.id}}
{{else}}{{#if rounds.chain}}从最初需求到上一轮的完整原文（已内联，不用再查，按轮次从旧到新；每轮末尾的 ack 是那一轮 AI 回填的完成总结，已压缩为「首尾各 10 字」，要看全文用 chain）：
{{#each rounds.chain}}
<round turn="{{turnNo}}" task="#{{id}}">
{{xmlBlock "text" text}}
{{#if attachLine}}{{xmlBlock "attachments" attachLine}}
{{/if}}{{xmlBlock "ack" (ellipsis summary)}}
</round>
{{/each}}{{else}}{{#if rounds.parent.summary}}直接来源任务 #{{rounds.parent.id}} 的完成总结（首尾各 10 字，全文：nx-kv localtask chain --id {{task.id}}）：{{ellipsis rounds.parent.summary}}
{{/if}}直接来源任务 #{{rounds.parent.id}} 的正文没有随交付带上：nx-kv localtask show --id {{rounds.parent.id}}
{{/if}}{{/if}}{{#if rounds.rootText}}{{xmlBlock "task-tree" rounds.rootText}}{{else}}任务树未随交付带上：nx-kv localtask chain --id {{task.id}}{{/if}}
{{/if}}{{#if (not rounds)}}上一轮的正文没有随交付带上：nx-kv localtask chain --id {{task.id}}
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
