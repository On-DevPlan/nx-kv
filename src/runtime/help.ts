// help：完全由命令表生成。三层渐进——
//   L0 `nx-kv` / `help`       模块分组 + 每条一行骨架（短用法 + 一句摘要）
//   L1 `help <模块|命令组>`    过滤后的同一张骨架表
//   L2 `<命令> --help`        单条命令的完整参数说明（分节 / 别名合并 / 默认值）
//
// 「短用法」是 help 专用的：错误信息里的「用法:」走 spec.usageOf 的全量串，
// 那是 agent-workflow.md 声明的对外契约（agent 靠它分类失败），不能为 help 变短。
// help 曾经直接拿全量 usage 排表：68k 字符、最长行 1109 字符——上层就该只给骨架。
import { APP_NAME } from '../core/paths.js';
import { badInput } from '../core/errors.js';
import { MODULES } from './registry.js';
import { cliPathsOf, usageOf, type AnyAction } from './spec.js';
import type { FieldDesc } from './zod-bridge.js';

/** L0/L1 的一行摘要：只取第一句，过长截断——完整说明在 L2（<命令> --help）。 */
export function briefOf(summary: string | undefined): string {
  if (!summary) return '';
  const cut = summary.search(/[。；;\n]/);
  const head = cut > 0 ? summary.slice(0, cut) : summary;
  return head.length > 72 ? head.slice(0, 72) + '…' : head;
}

/** 值占位符：枚举展开候选（`pending|plan`），其余统一「值」——类型词（string/kv）对人没信息量。
 *  字段的完整说明只在 L2（<命令> --help）出现。 */
function placeholderOf(f: FieldDesc): string {
  if (f.enumValues?.length) return f.enumValues.join('|');
  return f.kind === 'boolean' ? '' : '值';
}

/** help 专用的骨架用法：路径 + 位置参数 + 必填 flag；可选项折叠成一个 [选项]。 */
export function shortUsageOf(action: AnyAction): string {
  if (!action.fields) return usageOf(action); // legacy 内建命令（serve/help/version），本身就短
  const fields = action.fields as FieldDesc[];
  const [path] = cliPathsOf(action);
  const parts: string[] = [APP_NAME, ...(path || [])];
  for (const f of fields.filter((x) => x.positional)) {
    parts.push(f.required ? `<${f.name}>` : `[${f.name}]`);
  }
  if (action.restArg) parts.push(`<${action.restArg}...>`);
  // 必填 flag 是骨架的一部分（漏了必失败）；可选的统一 [选项]，细节归 L2
  for (const f of fields.filter((x) => !x.positional && x.required)) {
    parts.push(f.kind === 'boolean' ? `--${f.name}` : `--${f.name} <${placeholderOf(f)}>`);
  }
  if (fields.some((x) => !x.positional && !x.required)) parts.push('[选项]');
  return parts.join(' ');
}

/** 帮助主题归一成 token 列表：`'localtask get'` / `['localtask','get']` / undefined 同一口径。
 *  多词主题（`localtask help get`、`help localtask get`）靠它拆开，再逐段比对命令路径。 */
export function helpTopicTokens(topic?: unknown): string[] {
  if (topic === undefined || topic === null) return [];
  if (Array.isArray(topic)) return topic.map(String).map((s) => s.trim()).filter(Boolean);
  const s = String(topic).trim();
  return s ? s.split(/\s+/) : [];
}

/** 主题 token 恰好等于某条命令的 CLI 路径（或别名）时返回那条命令。
 *  多词主题的本意是「点名一条命令」，等价于 `<命令> --help`。 */
export function commandByTopicPath(
  commands: readonly AnyAction[],
  tokens: readonly string[],
): AnyAction | undefined {
  if (!tokens.length) return undefined;
  return commands.find((c) => cliPathsOf(c).some((p) => p.length === tokens.length && p.every((seg, i) => seg === tokens[i])));
}

/** 解析帮助主题。既接受模块 id（repos），也接受命令组（repo）、完整命令路径
 *  （`localtask get`，多词）与命令 id（`repo.add`）——用户脑子里想的是「相关的东西」，
 *  不会去记内部命名。
 *  这条路径不能报错退出：`nx-kv help <随便什么>` 失败会让最需要帮助的人卡住。 */
export function helpEntries(commands: readonly AnyAction[], topic?: unknown): readonly AnyAction[] {
  const tokens = helpTopicTokens(topic);
  if (!tokens.length) return commands;

  // 完整命令路径优先于组名：`help localtask get` 指的是那一条，不是整个 localtask
  const exact = commandByTopicPath(commands, tokens);
  if (exact) return [exact];

  const t = tokens.join(' ');
  if (tokens.length === 1 && MODULES.some((m) => m.id === t)) {
    return commands.filter((c) => (c.module || 'platform') === t);
  }

  // 命令组：匹配 CLI 路径首段（`nx-kv repo add` 的 repo）
  const byRoot = tokens.length === 1 ? commands.filter((c) => cliPathsOf(c)[0]?.[0] === t) : [];
  if (byRoot.length) return byRoot;

  // 命令本身的 id 也认（如 `nx-kv help repo.add`）
  const byId = commands.filter((c) => c.id === t);
  if (byId.length) return byId;

  const topics = [...new Set(commands.map((c) => c.module || 'platform'))].join(', ');
  throw badInput(`未知帮助主题: ${t}（可用模块: ${topics}；或命令组如 repo / skill / gh）`);
}

/** 按主题 token 渲染帮助：空 = 概览；完整命令路径 = 该条详情；其余 = 分组骨架表。
 *  `help <主题…>` 与 `<组> --help` / `<命令> --help` 共用它，三处不会漂移。 */
export function renderHelpTopic(actions: readonly AnyAction[], topic: unknown, version: string): string {
  const tokens = helpTopicTokens(topic);
  if (!tokens.length) return renderHelp(actions, undefined, version);
  const cmd = commandByTopicPath(actions, tokens);
  return cmd ? commandHelpText(cmd) : renderHelp(actions, tokens.join(' '), version);
}

export function renderHelp(actions: readonly AnyAction[], topic: unknown, version: string): string {
  const entries = helpEntries(actions, topic);
  const lines: string[] = [];
  if (!helpTopicTokens(topic).length) {
    lines.push(`${APP_NAME} · nx-kv v${version}`);
    lines.push('本机任务队列 + 仓库/文档中枢：serve 驱动 CLI 与 Web，同源同构。');
    lines.push('');
  }

  const groups = new Map<string, AnyAction[]>();
  for (const c of entries) {
    const mod = c.module || 'platform';
    if (!groups.has(mod)) groups.set(mod, []);
    groups.get(mod)!.push(c);
  }

  for (const [mod, list] of groups) {
    const title =
      MODULES.find((m) => m.id === mod)?.title || (mod === 'platform' ? '平台命令' : mod);
    lines.push(title + ':');
    const rows = list.map((c) => ({ usage: shortUsageOf(c), brief: briefOf(c.summary) }));
    const width = Math.max(...rows.map((r) => r.usage.length));
    for (const r of rows) lines.push('  ' + r.usage.padEnd(width + 2) + r.brief);
    lines.push('');
  }

  lines.push('通用:');
  lines.push('  --json    机器可读输出（给需要结构化字段的查询用；交付的 instruction 会转义成 \\n 一行）');
  lines.push('  --xml     把交付的 instruction 区块逐字原样打印（与 --json 二选一）');
  lines.push('          读交付内容用默认输出（不加 --json）：它就是引擎封装的 context 原文');
  lines.push('  --wizard  交互式向导：缺什么问什么 → 回看/修改 → 生成可复跑命令 → 执行');
  lines.push('          等价写法 nx-kv wizard <命令>；非交互环境（stdin 非 TTY）不提问，直接报缺哪些参数');
  lines.push('');
  lines.push('往下走:');
  lines.push(`  ${APP_NAME} help <模块>      列出某模块或命令组（如 repo）的子命令`);
  lines.push(`  ${APP_NAME} <命令> --help   看一条命令的完整参数说明（含默认值与枚举候选）`);
  return lines.join('\n');
}

// L2：单条命令的完整说明。分节而不是一行大串；
// 「同 --xxx（驼峰写法）」的别名说明合并进本体行，不再各自占一段。

interface FlagRow {
  names: string[];
  desc: string;
  required: boolean;
  hasDefault: boolean;
  defaultValue?: unknown;
}

const norm = (n: string): string => n.replace(/-/g, '').toLowerCase();

function flagRowOf(f: FieldDesc): FlagRow {
  const names = f.kind === 'boolean' ? [`--${f.name}`] : [`--${f.name} <${placeholderOf(f) || f.name}>`];
  return {
    names,
    desc: f.hint ?? '',
    required: f.required,
    hasDefault: f.default !== undefined,
    defaultValue: f.default,
  };
}

/** 把别名 flag（「同 --xxx」说明 / 连字符-驼峰孪生）并进本体，返回按声明序的行。 */
function mergeAliasFlags(flags: readonly FieldDesc[]): FlagRow[] {
  const rows: FlagRow[] = [];
  const indexByNorm = new Map<string, number>();
  for (const f of flags) {
    const same = /^同\s*--([\w-]+)/.exec(f.hint ?? '');
    const idx =
      (same && indexByNorm.get(norm(same[1]!))) ?? indexByNorm.get(norm(f.name)) ?? undefined;
    if (idx !== undefined && idx >= 0 && idx < rows.length) {
      const head = rows[idx]!;
      head.names.push(`--${f.name}`);
      // 本体没有说明、孪生有 → 采纳孪生的（顺序不定时说明别丢）
      if (!head.desc && f.hint && !same) head.desc = f.hint;
      continue;
    }
    indexByNorm.set(norm(f.name), rows.length);
    rows.push(flagRowOf(f));
  }
  return rows;
}

function renderFlagSection(rows: readonly FlagRow[]): string[] {
  const lines: string[] = [];
  const cells = rows.map((r) => r.names.join(', ') + (r.required ? ' (必填)' : ''));
  const width = Math.max(...cells.map((c) => c.length));
  rows.forEach((r, i) => {
    const desc = r.hasDefault ? `${r.desc}（默认 ${String(r.defaultValue)}）` : r.desc;
    lines.push('  ' + cells[i]!.padEnd(width + 2) + desc);
  });
  return lines;
}

/** `nx-kv <命令> --help` 的正文：只讲这一条，而不是整个模块——
 *  之前这里传的是 cmd.cli[0]，对别名 action（cli 是数组的数组）会拼出 "bundled,list"。 */
export function commandHelpText(cmd: AnyAction): string {
  const lines: string[] = ['用法: ' + shortUsageOf(cmd)];
  if (cmd.summary) lines.push('', cmd.summary);
  lines.push('');

  const aliases = cliPathsOf(cmd).slice(1).map((p) => APP_NAME + ' ' + p.join(' '));
  if (aliases.length) lines.push('别名: ' + aliases.join('  ·  '));
  if (cmd.http) lines.push('对应路由: ' + cmd.http[0] + ' ' + cmd.http[1]);
  lines.push('所属模块: ' + (cmd.module || 'platform'));

  const fields = (cmd.fields ?? []) as FieldDesc[] | undefined;
  if (!fields?.length) return lines.join('\n');

  const positionals = fields.filter((f) => f.positional);
  const flags = fields.filter((f) => !f.positional);

  if (positionals.length) {
    lines.push('', '位置参数:');
    const cells = positionals.map((f) => (f.required ? `<${f.name}>` : `[${f.name}]`));
    const width = Math.max(...cells.map((c) => c.length));
    positionals.forEach((f, i) => {
      const note = f.required ? '必填' : '可选';
      lines.push('  ' + cells[i]!.padEnd(width + 2) + [note, f.hint ?? ''].filter(Boolean).join(' · '));
    });
  }

  if (flags.length) {
    lines.push('', '选项:');
    lines.push(...renderFlagSection(mergeAliasFlags(flags)));
  }

  return lines.join('\n');
}

/** `nx-kv <命令> --help` 的出口；write 可注入（缺必填参数的错误路径补打到 stderr）。 */
export function printCommandHelp(cmd: AnyAction, write: (s: string) => void = console.log): void {
  write(commandHelpText(cmd));
}
