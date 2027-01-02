// timecheck-onget 段（order 65 / get 链）：时间目标**启动介绍**（#161 用户口径三段化——
// onget 一段介绍、oncheck 一段进度、ondone 一段拦截）。
//
// 一个段一个文件：正文就是这个类里的 BUILTIN。出厂指令完整写在正文里（所见即所得）；
// goal.check 只装用户自定义 prompt（timegoal set/update --prompt），有值时整体替换。
import { z } from 'zod';
import { PromptPlugin, type TemplateText } from '../base.js';
import { goalShape, rtShape, taskShape } from './goal-shape.js';

const schema = z.strictObject({ goal: goalShape, task: taskShape, rt: rtShape });

// 出厂指令正文（#161）：完整写在段模板里——设置页所见即所得，编辑这里的正文
// 对 get 交付与 timegoal check CLI 同时生效（CLI 的「本轮提示词」也走这条链渲染）。
// goal.check 只装「用户自定义的 per-goal 提示词」（timegoal set/update --prompt），
// 出厂模板不再落库到 goals.prompt（落库原文 ≠ 自定义），没有自定义就走下面的正文。
const BUILTIN: TemplateText = {
  id: 'builtin',
  name: '系统内置',
  text: `{{#if goal.check}}
{{goal.check}}
{{else}}{{#if goal.goalKey}}
  调用你agent里面的todolist工具 更新todo队列 , 最后一步是check, 不要擅自终止和自以为完成,必须在系统内置的todo列表下持续更新和完成任务,记得标记上一轮的任务和动态创建任务队列 
〔时间目标 · 启动〕本任务领取即计时，持续 {{goal.durationHuman}}（截止 {{goal.deadline}}）。
时间目标是质量预算，不是倒计时：到点前把交付做扎实，到点后把改动收敛到可交接。
- 每轮推进先执行：nx-kv timegoal check --task {{goal.goalKey}} --summary "<本轮具体产出与证据>"
- 每轮派独立 sub agent 按 10 分制评审（功能 3 / 验证 3 / 清理 2 / 遗留 2）；低于 9 分，把扣分项当下一轮路线图。
- 时间未到不得 done。「等待到点」「已全部完成」不是进度，是空转——换一个角度继续。
- check 返回 reached:true 且最终评审达标后，才允许：nx-kv localtask done --id {{task.id}} --summary "<完成总结>"
{{#if goal.extra}}
附加要求（发布方）：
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
