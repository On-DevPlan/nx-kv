// timecheck-ondone 段（order 50 / done 链）：未到点不许 done 的拦截文案。
//
// #315 重构：只讲门禁事实（到哪了、还不能 done）+ 固定命令；做什么的判断交给
// router 插件（rt，done 阶段也会带）。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { goalShape, rtShape, taskShape } from './goal-shape.js';

const schema = z.strictObject({ goal: goalShape, task: taskShape, rt: rtShape });

const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if goal.blocked}}
〔完成门禁〕任务 #{{task.id}} 还不能 done：持续 {{goal.durationHuman}}，已过 {{goal.elapsedHuman}}（{{percent goal.elapsedSec goal.durationSec}}%）{{#if goal.reached}}，时间已到{{else}}，剩余 {{goal.remainingHuman}}{{/if}}。
{{#if rt.prompt}}
〔本轮路由{{#if rt.route.id}} · {{rt.route.id}}{{/if}}〕
{{rt.prompt}}
{{/if}}
下一步：nx-kv timegoal check --task {{goal.goalKey}} --summary "<本轮产出与证据>"
到点且最终评审通过后：nx-kv localtask done --id {{task.id}} --summary "<完成总结>"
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
