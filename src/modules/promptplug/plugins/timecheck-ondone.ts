// timecheck-ondone 段（order 50 / done 链）：未到点不许 done 的拦截文案。
//
// 一个段一个文件：正文就是这个类里的 BUILTIN。
// 条件渲染（goal.blocked）——时间没到才输出，到了就整段消失。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { goalShape, rtShape, taskShape } from './goal-shape.js';

const schema = z.strictObject({ goal: goalShape, task: taskShape, rt: rtShape });

const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if goal.blocked}}
  调用你agent里面的todolist工具 更新todo队列 , 最后一步是check, 不要擅自终止和自以为完成
〔完成门禁〕任务 #{{task.id}} 还不能 done：持续 {{goal.durationHuman}}，已过 {{goal.elapsedHuman}}（{{percent goal.elapsedSec goal.durationSec}}%）{{#if goal.reached}}，时间已到{{else}}，剩余 {{goal.remainingHuman}}{{/if}}。

done 不是离开倒计时的出口。时间目标要的不是「耗到点」，而是「这段时间换来了更好的交付」。
{{#if goal.reached}}时间到了：先做最终独立评审（任务原文 + 本轮产出 + 验收标准，10 分制：功能 3 / 验证 3 / 清理 2 / 遗留 2），把扣分项改完、写清遗留，再 done。
{{else}}{{#if (gte (percent goal.elapsedSec goal.durationSec) 83)}}只剩最后 1/6：把这段时间用于对抗性评审与补齐短板，不要用等待把表填满。
{{else}}时间还有：继续推进主线；每轮都问「这轮多出了什么可验证的新东西」。{{/if}}{{/if}}

如果此刻你想写的是「已完成，等待到点」——这正是要打断的空转。选一个全新角度继续：真实数据走查 / 回归 / 边界 / 错误路径 / 性能 / 文档 / 可维护性 / 下一位维护者会踩的坑。
如果你觉得已经无事可做：不是任务完成了，是验收标准太松——把标准写严再走一遍，而不是耗到点。
{{#if (and goal.checks (lte goal.sinceLastCheckSec 600))}}
⚠️ 距上次检查不到 10 分钟：这轮很可能没有新进展。先派 sub agent 找一个全新切入角度，拿新产出再来。
{{/if}}
每轮推进先跑：nx-kv timegoal check --task {{goal.goalKey}} --summary "<本轮具体产出与证据>"
到点且最终评审达到 9/10 后，再：nx-kv localtask done --id {{task.id}} --summary "<完成总结>"
{{/if}}`,
};

export class TimecheckOndonePlugin extends PromptPlugin<typeof schema> {
  readonly id = 'timecheck-ondone';
  readonly order = 50;
  readonly group = 'done' as const;
  readonly tag = 'nx-kv.timecheck-ondone';
  readonly label = '完成门禁提示（timegoal）';
  readonly dataSchema = schema;
  readonly templates = [BUILTIN];

  constructor(template = '') { super(template); }
  protected buildData() { return {} as never; }
}
