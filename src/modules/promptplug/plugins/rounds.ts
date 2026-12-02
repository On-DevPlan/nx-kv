// 旧段 `rounds` 的兼容件（2026-12-02 起不再注册为插件）。
//
// 派生边分四种后，轮次上下文拆成 round.reopen / round.comment / round.fork 三段，
// 段 id 变了——用户在设置页给旧段 `rounds` 定制过的模板不能凭空作废：
// 工厂在新段没有自定义时回落到旧段的那份（比对基准 = 这里的旧内置正文，
// 用户只是「复制内置没改过」则仍跟随新内置）。
//
// 旧段不再出现在注册表里（设置页不再列出它），存储里的旧条目留着无害。
/** 旧段 id（模板存储 key）。 */
export const LEGACY_ROUNDS_SEGMENT = 'rounds';

/** 旧内置正文（回落到旧段模板时的比对基准——「没改过内置」就跟随新内置）。 */
export const LEGACY_ROUNDS_BUILTIN = `{{#if (gt task.round 1)}}本轮是第 {{task.round}} 轮（由反馈派生）：正文只写这一轮要改什么，不是完整需求。
{{#if rounds.parent}}上一轮 #{{rounds.parent.id}}（第 {{rounds.parent.round}} 轮）标题：{{rounds.parent.title}}
{{/if}}{{#if rounds.parent.summary}}上一轮完成总结：{{rounds.parent.summary}}
{{/if}}{{#if rounds.root}}原始需求在 #{{rounds.root.id}}：{{rounds.root.title}}
{{/if}}需要更早的轮次或某轮的完整正文：nx-kv localtask chain --id {{task.id}}
{{/if}}`;
