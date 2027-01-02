// timecheck-onget 段（order 65 / get 链）：时间目标**启动契约**（#161 三段化的第一段）。
//
// #315 重构：模板只讲事实与固定动作（领取即计时 / check / done 门禁），不再写「这轮该做什么」
// 的判断——每轮的行动由 prompt-plug-hook 的 rt（router 插件）给。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { goalShape, rtShape, taskShape } from './goal-shape.js';

const schema = z.strictObject({ goal: goalShape, task: taskShape, rt: rtShape });

// 出厂指令正文完整写在段模板里（设置页所见即所得）。
// goal.check 只装「用户自定义的 per-goal 提示词」，有值时整体替换出厂正文。
const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if goal.check}}
{{goal.check}}
{{else}}{{#if goal.goalKey}}
〔时间目标 · 启动〕任务 #{{task.id}} 领取即计时：持续 {{goal.durationHuman}}，截止 {{goal.deadline}}。

〔固定动作〕
1. 用你的 todo 工具维护清单：开始前列步骤、做完标记；最后一步是 check。
2. 每轮推进后如实回报：nx-kv timegoal check --task {{goal.goalKey}} --summary "<本轮具体产出与证据>"
   check 的返回里带「本轮路由」——下一轮做什么以路由为准。
3. 时间未到不得 done；check 返回 reached:true 且最终评审通过后，才允许：nx-kv localtask done --id {{task.id}} --summary "<完成总结>"
{{#if goal.extra}}
〔附加要求（发布方）〕
{{goal.extra}}
{{/if}}
{{/if}}{{/if}}`,
};

export class TimecheckOngetPlugin extends PromptPlugin<typeof schema> {
  readonly id = 'timecheck-onget';
  readonly order = 65;
  readonly group = 'get' as const;
  readonly tag = 'nx-kv.timecheck-onget';
  readonly label = '时间目标启动';
  readonly dataSchema = schema;
  readonly templates = [BUILTIN];

  constructor(template = '') { super(template); }
  protected buildData() { return {} as never; }
}
