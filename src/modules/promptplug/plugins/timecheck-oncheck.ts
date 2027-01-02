// timecheck-oncheck 段（order 30 / check 链，**该链唯一段**）：时间目标进度 + 每轮检查提醒。
//
// #161 用户口径三段化（onget 一段介绍 / oncheck 一段进度 / ondone 一段拦截）：
// 进度行 + 每轮检查提醒合并于此，用户自定义 prompt 作为 goal.check 注入。判据
// goal.goalKey（任务级 goal）；目录级目标只有 statusLine 一行。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { goalShape, rtShape, taskShape } from './goal-shape.js';

const schema = z.strictObject({ goal: goalShape, task: taskShape, rt: rtShape });

const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if goal.goalKey}}
    调用你agent里面的todolist工具 更新todo队列 , 最后一步是check, 不要擅自终止和自以为完成,必须在系统内置的todo列表下持续更新和完成任务,记得标记上一轮的任务和动态创建任务队列,列出todo列表. 

〔时间目标〕任务 #{{task.id}} 正在计时：持续 {{goal.durationHuman}}，已过 {{goal.elapsedHuman}}（{{percent goal.elapsedSec goal.durationSec}}%），{{#if goal.reached}}已到点（超时 {{formatDuration goal.overtimeSec}}）{{else}}剩余 {{goal.remainingHuman}}{{/if}}。
{{#if (gt (checksLeft goal.remainingSec goal.checks) 0)}}
〔check 节奏〕按你之前最长的一次检查间隔，当前状况下最少还需要调用 {{checksLeft goal.remainingSec goal.checks}} 次 check 命令才能完成任务；别等时间自己走完，每推进一点就 check 一次。
{{/if}}

把剩余时间当成质量预算，而不是等着被消耗的倒计时。
{{#if goal.reached}}时间到了：先别急着 done。做一次最终独立评审，把改动收敛到可交付、可复现、可交接的状态；写清遗留，再 done。
{{else}}{{#if (gte (percent goal.elapsedSec goal.durationSec) 83)}}只剩最后 1/6。这是最容易被浪费的一段：不要收摊等点，把力气用在最后的对抗性评审——边界、回归、真实数据、可维护性。
{{else}}{{#if (gte (percent goal.elapsedSec goal.durationSec) 50)}}已过半。主线应该能跑通了；接下来每轮都问自己：这轮比上轮多出了什么可验证的东西？
{{else}}时间尚足。先啃主线，再补细节；不要用「还早」换拖延。{{/if}}{{/if}}{{/if}}
〔怎么判断一轮是否真的推进〕
每轮先问自己三个问题：这一轮产出了什么上一轮没有的可验证东西？如果用户现在验收，最可能失望的是什么？下一步做什么能把评分往上抬？
派一个独立 sub agent 做评审。只给它三样东西：任务原文、本轮产出（diff / 测试输出 / 截图 / 命令结果）、验收标准；不要给它你的会话历史，也不要告诉它「我认为已经完成」。
让它按 10 分制打分，并写明扣分项：
  功能完整性 3 分 · 真实验证 3 分 · 清理与收尾 2 分 · 遗留说明 2 分。
9 分以下不是「差不多」，是「还有明确的下一件事」：把扣分项直接当作下一轮的路线图，改完再评。
9 分以上也别停：继续找最可能被用户或下一位维护者挑出来的问题。
如果确实找不到可改进的：不是任务完成了，是验收标准太松。把标准写严（真实用户路径 / 失败路径 / 边界 / 可维护性），按新标准再走一遍；必要时把卡点和下一步写进 summary 交给发布方判断，而不是耗到点。

〔空转的识别与打断〕
- 「等待到点」「剩余时间不足，继续等待」「实现与验证均完成」——这些不是进度，是把时间目标当成打卡。看到自己写出这类句子，立刻停手，换一个全新切入角度。
- 可用的角度：换模块 / 换真实数据 / 换验证方式（手动走一遍、加回归、加边界）/ 补测试 / 补文档 / 性能 / 无障碍 / 错误路径 / 可维护性 / 下一位接手的人会踩什么坑。
- 如果确实卡住：把卡点写成最小可复现实验，派 sub agent 独立调查；不要用 sleep 或反复汇报同一个现状来填时间。
{{#each goal.checks}}{{#if @last}}
〔你上一轮说〕{{summary}}
两轮之间如果没有可验证的新产出，就不是推进，只是把同一句话换个说法。
{{/if}}{{/each}}
{{#if (and goal.checks (lte goal.sinceLastCheckSec 600))}}
⚠️ 距上次检查不到 10 分钟：这轮很可能没有新进展。先停一下，确认多出了什么可验证的东西，再继续。
{{/if}}
一直进行check 不要等待时间完成才done
每轮检查：nx-kv timegoal check --task {{goal.goalKey}} --summary "<本轮具体产出与证据>"
{{#if rt.prompt}}
〔本轮路由{{#if rt.route.id}} · {{rt.route.id}}{{/if}}〕
{{rt.prompt}}
{{/if}}
{{#if goal.extra}}
附加要求（发布方）：
{{goal.extra}}
{{/if}}
{{/if}}
{{#if goal.statusLine}}
{{goal.statusLine}}
{{/if}}`,
};

export class TimecheckOncheckPlugin extends PromptPlugin<typeof schema> {
  readonly id = 'timecheck-oncheck';
  readonly order = 30;
  readonly group = 'check' as const;
  readonly tag = 'nx-kv.timecheck-oncheck';
  readonly label = '时间目标检查';
  readonly dataSchema = schema;
  readonly templates = [BUILTIN];

  constructor(template = '') { super(template); }
  protected buildData() { return {} as never; }
}
