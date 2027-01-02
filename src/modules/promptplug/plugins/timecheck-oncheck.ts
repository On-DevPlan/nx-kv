// timecheck-oncheck 段（order 30 / check 链，该链唯一段）：任务本体 + 每轮进度事实 + 插件给的路由。
//
// #315 重构：模板不做「action 判断」——不写 1/6、过半、时间尚足之类的阶段提示，也不列
// 可选角度菜单；这些判断全部交给 router 插件（rt.prompt）。模板只给：任务本体、进度事实、
// 上一轮自报、本轮路由、check 命令。
// #324：check 的返回要能独立看懂——没读到 get 交付的 agent 手上有任务本体才谈得上推进。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { goalShape, rtShape, taskShape } from './goal-shape.js';

const schema = z.strictObject({ goal: goalShape, task: taskShape, rt: rtShape });

const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if goal.goalKey}}
〔时间目标〕任务 #{{task.id}}：持续 {{goal.durationHuman}}，已过 {{goal.elapsedHuman}}（{{percent goal.elapsedSec goal.durationSec}}%），{{#if goal.reached}}已到点（超时 {{formatDuration goal.overtimeSec}}）{{else}}剩余 {{goal.remainingHuman}}{{/if}}。
{{#if task.text}}
〔任务本体〕
{{task.text}}
{{/if}}
{{#each goal.checks}}{{#if @last}}
〔你上一轮说〕{{summary}}
{{/if}}{{/each}}
{{#if rt.prompt}}
〔本轮路由{{#if rt.route.id}} · {{rt.route.id}}{{/if}}〕
{{rt.prompt}}
{{/if}}
每轮推进后回报：nx-kv timegoal check --task {{goal.goalKey}} --summary "<本轮产出与证据>"
{{#if goal.extra}}
〔附加要求（发布方）〕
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
