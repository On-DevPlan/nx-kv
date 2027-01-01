// 通用 CLI 运行器：解析 argv → 匹配 action → 校验 → 执行 → 渲染。
//
// 双通道：业务 action 走 @action 装饰的 zod 契约（归一化 + zod 校验）；legacy flags
// 表契约只服务 runtime 内建命令。token 扫描两层共用，只在「归一化 + 校验」处分叉。
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { APP_NAME, DEFAULT_PORT } from '../core/paths.js';
import { toErrorPayload, exitCodeOf, badInput, CODES } from '../core/errors.js';
import { ACTIONS, registry } from './registry.js';
import type { Registry } from './registry.js';
import {
  cliPathsOf,
  argSpecsOf,
  flagSpecsOf,
  applySpec,
  usageOf,
  entryOf,
  type AnyAction,
  type ArgSpecInput,
} from './spec.js';
import { normalizeCliValue, parseZodInput, type FieldDesc } from './zod-bridge.js';
import type { ZodBoundAction } from './action-decorator.js';
import { helpEntries, renderHelp, renderHelpTopic, printCommandHelp } from './help.js';
import { publishCommandTable } from '../core/command-table.js';
import { booleanNamesOf, mapPositionals, mapZodTokens, scanTokens } from './args.js';
import { cmdServe, type ServeCtx } from './serve.js';
import { describeMissing } from './wizard/plan.js';
import type { Prompts } from './wizard/prompts.js';

const VERSION: string = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
).version;

// ---- 平台命令：不属于任何功能域，不参与 action 表 ----
// 用与 action 相同的形状声明，好让参数解析与 help 生成保持同一套逻辑。
// serve / help / version 留在此处：它们要看注册表与命令表全集（模块 import runtime 会成环），
// serve 还要挂 localtask 的面板占位（迁入 platform 的计划见 plan/174 偏离表）。
const BUILTINS: AnyAction[] = [
  {
    id: 'serve',
    cli: ['serve'],
    summary: '启动 Web 面板（默认 :7877；--port N 改端口；--no-open 不开浏览器；--allow-origin 收紧跨域来源；端口上已有本面板则直接打开它；NX_SERVE_NO_OPEN=1 全局不开浏览器）',
    flags: {
      port: { type: 'number', default: DEFAULT_PORT },
      'no-open': { type: 'boolean' },
      // --auto-exit：面板（web）全关且无等待中的主题时，serve 自动退出。
      // 用户手动 `nx-kv serve` 默认不带该标志；wait 临时拉起 serve 时会加
      // --no-open --auto-exit，用完即让位。
      'auto-exit': { type: 'boolean', hint: '面板关闭后空闲自释放（wait 临时拉起实例专用）' },
      // 宽限期：连续多久无面板活动后才允许释放（与 --auto-exit 配合使用）
      idle: { type: 'number', hint: '空闲宽限期（秒；与 --auto-exit 配合，默认 120）' },
      // --allow-origin：跨域来源白名单（逗号分隔）。缺省 = 放行全部——面板要能被
      // 内网穿透 / 移动端访问（任务 #57）。收紧时只放行指定来源。
      'allow-origin': { type: 'string', hint: '跨域来源白名单（逗号分隔）；缺省放行全部' },
    },
    run: (ctx) => cmdServe(ctx as ServeCtx),
  },
  {
    id: 'help',
    cli: ['help'],
    summary: '显示帮助；可跟模块 / 命令组 / 完整命令路径（多词，如 `nx-kv help localtask get`）',
    // topic 是尾部收参（rest）：多词主题 `help localtask get` 的两段都要收进来，
    // 否则会被当成「多余的位置参数」拒绝。
    args: [{ name: 'topic', required: false, rest: true }] as ArgSpecInput[],
    // 走标准 action 形态：--json 时 emit 会序列化返回的条目，
    // 于是 `help --json` 输出的是可解析的命令表而非帮助文本
    run: (ctx) => helpEntries(ALL_COMMANDS, (ctx as { topic?: unknown }).topic).map(entryOf),
    // 渲染与 `<命令> --help` / `<组> --help` 同一出口（renderHelpTopic）：
    // 完整命令路径给单条详情，模块 / 命令组给骨架表。
    render: (_entries, ctx) => renderHelpTopic(ALL_COMMANDS, (ctx as { topic?: unknown }).topic, VERSION),
  },
  // render 让 `nx-kv version` 输出裸版本号（脚本里可 `V=$(nx-kv version)`），
  // 而 `--json` 仍走序列化，保持机器可读
  { id: 'version', cli: ['version'], summary: '显示版本', run: () => VERSION, render: (v) => String(v) },
];

export const ALL_COMMANDS: readonly AnyAction[] = [...BUILTINS, ...ACTIONS];

// 命令表快照：registry 已经发布过「action 版」，这里覆盖成**含平台命令的完整版**。
// 面板（/api/bootstrap）读的是同一个格子，所以 CLI 跑起来后两边看到的是同一张表。
publishCommandTable(ALL_COMMANDS.map(entryOf));

// ---- 参数解析 ----

/** @action 装饰的 zod 通道 action（channel 标记由 zodActionsOf 写入）。 */
function isZodAction(cmd: AnyAction): cmd is ZodBoundAction & AnyAction {
  return cmd.channel === 'zod';
}

// 全局 flag 先摘掉：它们可以出现在 argv 任意位置，不属于任何 action 的声明。
export function splitGlobals(argv: string[]): {
  rest: string[];
  json: boolean;
  xml: boolean;
  wizard: boolean;
} {
  const rest: string[] = [];
  let json = false;
  let xml = false;
  let wizard = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--json') {
      json = true;
      continue;
    }
    // #128：交付里的类 XML 区块在 JSON 字符串里换行会被写成 \n；
    // --xml 让 instruction 原样打印（真实换行、标签不转义），给按文本/XML 读 stdout 的消费方。
    if (a === '--xml') {
      xml = true;
      continue;
    }
    // --wizard：进交互式向导（缺什么问什么 → 回看 → 生成可复跑命令）。
    // 全局 flag 而非某条命令的参数：向导由**入参声明**驱动，不该逐条命令各写一遍。
    if (a === '--wizard') {
      wizard = true;
      continue;
    }
    rest.push(a);
  }
  return { rest, json, xml, wizard };
}

/** 从交付数据里取出原样 instruction（类 XML 区块）；没有就返回 null。 */
export function xmlInstructionOf(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const v = (data as Record<string, unknown>).instruction;
  return typeof v === 'string' && v.trim() ? v : null;
}

/**
 * #130：交付类命令（get / preview）用 --json 时，给 stderr 的提醒语。
 *
 * 交付的 instruction 是引擎**封装好的 context 原文**，不是给程序解析的数据。JSON 会把
 * 换行转义成 \n，agent 再拿 JSON 解析器去"读"它，看到的只是一坨转义串——精心封装的
 * 上下文等于丢了。所以提醒：按原文读用默认输出 / --xml。
 * 只对**有 instruction 字段**的交付数据说；普通查询命令不该多嘴。
 */
export function deliveryJsonHint(data: unknown): string | null {
  if (xmlInstructionOf(data) === null) return null;
  return (
    '[nx-kv] 提示：本次输出的 instruction 是引擎封装的 context 原文（JSON 里换行已转义成 \\n）。\n' +
    '         要按原文读，用不带 --json 的默认输出，或加 --xml；不要用 JSON 解析器去解析它。\n'
  );
}

// 匹配命令：把声明路径与 argv 前缀逐 token 比较，选最长匹配。
// 逐 token 比较（而非只取「开头连续的非 flag token」）是必需的——有些命令路径
// 本身就含 flag（`skill install --list` 是「列出内置包」而非「安装」）。
// 最长优先则让 ['skill','central','add'] 压过 ['skill','central']，子命令与别名因此共存。
export function resolveCommand(argv: string[]): { cmd: AnyAction; path: string[]; rest: string[] } | null {
  let best: { cmd: AnyAction; path: string[]; len: number } | null = null;
  for (const cmd of ALL_COMMANDS) {
    for (const path of cliPathsOf(cmd)) {
      if (path.length > argv.length || path.length <= (best?.len ?? -1)) continue;
      if (path.every((seg, i) => seg === argv[i])) {
        best = { cmd, path, len: path.length };
      }
    }
  }
  return best ? { cmd: best.cmd, path: best.path, rest: argv.slice(best.len) } : null;
}


// 解析剩余 token。布尔 flag 不吞下一个 token —— 否则 `skill install --force demo`
// 会把 force 解析成字符串 'demo'，而 demo 本该是位置参数。
// 双通道共用这一层：bools 由调用方按通道算好传入。
export function parseRest(
  rest: readonly string[],
  cmd: AnyAction | { flags?: AnyAction['flags'] },
): { positionals: string[]; flags: Record<string, unknown> } {
  const bools = booleanNamesOf(cmd as AnyAction);
  return scanTokens(rest, bools);
}

// 未知 flag 直接报错——`--fiile` 这类拼写错误应该立刻被指出来，而不是被静默忽略
function assertKnownFlags(flags: Record<string, unknown>, cmd: AnyAction): void {
  const known = new Set(flagSpecsOf(cmd).map((f) => f.name));
  for (const k of Object.keys(flags)) {
    if (!known.has(k)) throw badInput(`未知参数 --${k}（用法见 ${APP_NAME} help）`);
  }
}

// ---- zod 通道的输入解析（模板同款，token 扫描与 legacy 共用） ----

// 映射与校验分两步：映射（mapZodTokens）只管「token → 字段名」，归一化与 zod 校验在后面。
// 向导层要用同一份映射先知道「用户给了哪些」，好只问缺的那些——所以这两步不能揉在一起。
// 导出：向导的「回读保真」用例要拿**生产解析器**回读自己生成的 token，
// 测试里另写一份解析器等于把要验的东西重做一遍。
export function parseZodChannel(cmd: ZodBoundAction, tail: readonly string[]): Record<string, unknown> {
  const fields = cmd.fields as FieldDesc[];
  const bools = booleanNamesOf(cmd);
  const { positionals, flags } = scanTokens(tail, bools);
  const { raw } = mapZodTokens(cmd, positionals, flags);

  const normalized: Record<string, unknown> = {};
  for (const f of fields) {
    if (!(f.name in raw)) continue;
    normalized[f.name] = normalizeCliValue(f, raw[f.name]);
  }
  // 缺必填项在 zod 之前先拦：点名叫什么缺了（必填），并把清单放 details.missing；
  // CLI 据此把该命令的 --help（含必填/可选表）补打到 stderr。zod 的泛化文案不够用。
  const missing = fields.filter((f) => f.required && !(f.name in normalized));
  if (missing.length) {
    const labels = missing.map((f) => (f.positional ? `<${f.name}>` : `--${f.name}`));
    throw badInput(`用法: ${usageOf(cmd)} —— 缺少必填参数: ${labels.join(' ')}`, {
      action: cmd.id,
      missing: labels,
    });
  }
  return parseZodInput(cmd.input, normalized, usageOf(cmd)) as Record<string, unknown>;
}

// ---- 输出 ----

// render 拿到 (data, ctx)，可以是 async——有些渲染需要补一点上下文才能标注
// （例如候选清单要标出哪一项是「当前」），而 `--json` 必须保持纯数据的旧形状。
async function emit(cmd: AnyAction, data: unknown, json: boolean, ctx: unknown, xml = false): Promise<void> {
  // 无返回值的命令（help / serve 这类）不该打印任何东西：落进 JSON.stringify(undefined)
  // 会打出字面量 "undefined"，让 `help --json` 的 stdout 不再是合法 JSON。
  if (data === undefined && !cmd.render) return;

  // #128：--json 与 --xml 二选一。JSON 会把 instruction 里的换行编码成 \n，
  // 严格按文本/XML 解析 stdout 的下游会失效；--xml 给的是逐字原样区块。
  if (xml) {
    if (json) throw badInput('--json 与 --xml 不能同时用：前者会转义区块里的换行，后者要逐字原样输出');
    const text = xmlInstructionOf(data);
    if (text !== null) {
      console.log(text);
      return;
    }
    // 命令没有 instruction 字段（普通 action）→ 回落到常规渲染，别静默打印空行
  }

  if (json) {
    if (data === undefined) return;
    // #130：instruction 是 context 原文，JSON 转义会毁掉它——往 stderr 提醒一句（理由见 deliveryJsonHint）。
    const hint = deliveryJsonHint(data);
    if (hint) process.stderr.write(hint);
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  if (cmd.render) {
    const text = await cmd.render(data, ctx);
    if (text !== undefined && text !== null && text !== '') console.log(text);
    return;
  }
  console.log(JSON.stringify(data, null, 2));
}

// 失败一律 exit 1；--json 下输出可解析的错误对象。
// error 保持字符串（历史契约），code 是可供 agent 分支的附加字段——
// 老消费方按字符串匹配「用法:」「未设置」「不存在」仍然可用。
function fail(err: unknown, json: boolean): void {
  const p = toErrorPayload(err);
  if (json) {
    const payload: Record<string, unknown> = { ok: false, error: p.message, code: p.code };
    if (p.details !== undefined) payload.details = p.details;
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.error('错误: ' + p.message);
  }
  process.exitCode = exitCodeOf(p.code);
}

/**
 * 缺参类失败时在交互终端里指一条路：同一组参数可以交给向导补齐。
 *
 * 只提示而**不改默认行为**：脚本/agent 拿到的仍是原来那条错误，退出码不变。
 * 条件收得很紧——`--json` 不掺 prose、已在向导里不指路、非 TTY 没有向导可用；
 * 而且必须真有可问的字段（describeMissing 与向导共用 questionsFor，不会指进空表单）。
 */
export function wizardHintFor(
  err: unknown,
  cmd: AnyAction | null,
  tail: readonly string[],
  opts: { json: boolean; viaWizard: boolean },
): string | null {
  if (!cmd || opts.json || opts.viaWizard) return null;
  if (!isZodAction(cmd) || !process.stdin.isTTY) return null;
  if (toErrorPayload(err).code !== CODES.INVALID_INPUT) return null;
  if (!describeMissing(cmd, tail).length) return null;
  const path = cliPathsOf(cmd)[0]?.join(' ') ?? cmd.id;
  return `提示: 缺参数可交互补全 —— ${APP_NAME} ${path} --wizard`;
}

// 命令组/模块/单条命令被点名但没带齐参数时的提示文案（缺什么 + 必填/可选清单）。
function describeMissingTopic(
  label: string,
  entries: readonly AnyAction[],
): { message: string; details: Record<string, unknown> } {
  if (entries.length === 1) {
    const fields = (entries[0]!.fields || []) as FieldDesc[];
    const required = fields.filter((f) => f.required).map((f) => (f.positional ? `<${f.name}>` : `--${f.name}`));
    const optional = fields.filter((f) => !f.required).map((f) => (f.positional ? `[${f.name}]` : `[--${f.name}]`));
    const optText = optional.length ? optional.join(' ') : '无';
    const message = required.length
      ? `缺少必填参数: ${required.join(' ')}（必填: ${required.join(' ')}；可选: ${optText}）`
      : `需要子命令或参数: ${label}（必填: 无；可选: ${optText}）`;
    return { message, details: { topic: label, required, optional } };
  }
  const message =
    `缺少子命令: ${label} —— ${label} 下必须选择一个子命令（共 ${entries.length} 条）；` +
    '<参数> 为必填，[参数] 为可选，[选项] 为可选开关。';
  return {
    message,
    details: {
      topic: label,
      subcommands: entries.map((e) => ({ id: e.id, command: 'nx-kv ' + (cliPathsOf(e)[0] || []).join(' ') })),
    },
  };
}

// ---- CliApp ----

export class CliApp {
  constructor(private reg: Registry) {}

  /** 全量命令表（help / bootstrap / 面板「CLI 等价」提示共用）。 */
  get commands(): readonly AnyAction[] {
    return [...BUILTINS, ...this.reg.actions];
  }

  /** 唯一对外入口：bin/kv.mjs 与 dev（tsx 直跑）都从 run(argv) 进。 */
  async run(argv: string[]): Promise<void> {
    const { rest, json, xml, wizard } = splitGlobals(argv);

    // 两种入口等价：`nx-kv <命令> --wizard` 与 `nx-kv wizard <命令>`。
    // 前缀形式在解析命令**之前**摘掉——向导的目标就是后面那整条命令，
    // 它的 flag 不能被目标命令的参数解析吃掉。
    let target = rest;
    let viaWizard = wizard;
    if (rest[0] === 'wizard') {
      viaWizard = true;
      target = rest.slice(1);
    }

    // --help 是求助 flag 而非命令参数：任意位置摘掉（顶层 / 组级 / 命令级三处入口）。
    // 摘掉后解析不到、但首 token 是命令组或模块（如 localtask）→ 按帮助主题列出子命令。
    const wantHelp = target.includes('--help');
    if (wantHelp) target = target.filter((t) => t !== '--help');

    // 尾随 / 中缀 help 词也是求助：`nx-kv localtask help get` ≡ `localtask get --help`。
    // 只有当 help **之前**的 token 解析不出「收位置参数的命令」时才当求助词——
    // 否则 `localtask add help` 里的 help 是任务正文，`localtask get help` 里的 help
    // 是 topic（get 不收位置参数，故仍按求助处理）。
    let helpWord: string[] | null = null;
    const helpAt = target.indexOf('help');
    if (helpAt > 0) {
      const prefix = target.slice(0, helpAt);
      const prefixHit = resolveCommand(prefix);
      const takesPositional = prefixHit
        ? argSpecsOf(prefixHit.cmd).length > 0 || Boolean(prefixHit.cmd.restArg)
        : false;
      if (!prefixHit || !takesPositional) helpWord = [...prefix, ...target.slice(helpAt + 1)];
    }

    // 求助统一出口：`--help` / help 词都收敛到 renderHelpTopic（概览 / 单条 / 组表）。
    // 主题始终是「去掉求助词之后的全部 token」，所以多词主题（`localtask get`）
    // 能精确命中单条命令，而不是只认首段。
    if (wantHelp || helpWord) {
      try {
        console.log(renderHelpTopic(this.commands, helpWord ?? target, VERSION));
        return;
      } catch {
        /* 不是已知帮助主题 → 落回正常分发（错误信息更贴近用户输入） */
      }
    }

    // 失败指路（wizardHintFor）要用：命中的命令与剩余 token 只在 try 里算得出来。
    let failedCmd: AnyAction | null = null;
    let failedTail: readonly string[] = [];

    try {
      if (viaWizard && !target.length) {
        throw badInput(
          `用法: ${APP_NAME} <命令> --wizard —— 向导需要一个目标命令（如 ${APP_NAME} wizard localtask add）`,
        );
      }

      const hit = resolveCommand(target);

      // 无参数、或只有全局 flag：显示帮助（退出码 0）
      if (!hit) {
        if (!target.length) {
          console.log(renderHelp(this.commands, undefined, VERSION));
          return;
        }
        // 已知命令组 / 模块 / 单条命令但没带齐参数（如 `nx-kv localtask`）：
        // 不当作「未知命令」直接拒绝，直接给出该命令（组）的 --help 结果，
        // 并说清缺什么：命令组缺子命令；单条缺哪些必填、哪些可选。退出码仍为 1。
        const label = target.join(' ');
        let topic: readonly AnyAction[] | null = null;
        try {
          topic = helpEntries(this.commands, label);
        } catch {
          /* 未知主题 → 下面的「未知命令」 */
        }
        if (topic && topic.length) {
          const missing = describeMissingTopic(label, topic);
          if (json) {
            fail(badInput(missing.message, missing.details), json);
            return;
          }
          console.log(missing.message);
          console.log('');
          if (topic.length === 1) printCommandHelp(topic[0]!);
          else console.log(renderHelp(this.commands, label, VERSION));
          process.exitCode = 1;
          return;
        }
        console.error(`未知命令: ${target.join(' ')}`);
        console.error('运行 ' + APP_NAME + ' help 查看用法');
        process.exitCode = 1;
        return;
      }

      const { cmd, rest: tail } = hit;
      failedCmd = cmd;
      failedTail = tail;

      if (wantHelp) {
        printCommandHelp(cmd);
        return;
      }

      if (viaWizard) {
        await this.runWizard(cmd, tail, { json, xml });
        return;
      }

      // 双通道分叉点：zod 走归一化 + zod 校验；legacy 走 flags 表（parseRest +
      // assertKnownFlags + mapPositionals + applySpec）。token 扫描两层共用。
      const input = isZodAction(cmd)
        ? parseZodChannel(cmd, tail)
        : parseLegacyChannel(cmd, tail);

      const data = await cmd.run!(input, { transport: 'cli' });
      await emit(cmd, data, json, input, xml);
    } catch (err) {
      fail(err, json);
      // 缺必填参数时把该命令的 --help（含必填/可选表）补打到 stderr——
      // 用法串一行读不完，分节表才看得出哪个必填、哪个可选。
      const details = toErrorPayload(err).details as { missing?: unknown } | undefined;
      if (!json && failedCmd && Array.isArray(details?.missing)) {
        console.error('');
        printCommandHelp(failedCmd, (s) => console.error(s));
        console.error('');
      }
      const hint = wizardHintFor(err, failedCmd, failedTail, { json, viaWizard });
      if (hint) console.error(hint);
    }
  }

  /**
   * 向导模式：缺什么问什么 → 回看/修改 → 确认 → 生成可复跑命令 → 执行。
   * 实现见模块级的 `runWizard`（要能被测试注入 prompts，所以不挂在类里）。
   */
  private async runWizard(
    cmd: AnyAction,
    tail: string[],
    opts: { json: boolean; xml: boolean },
  ): Promise<void> {
    await runWizard(cmd, tail, opts);
  }
}

/**
 * 向导模式：缺什么问什么 → 回看/修改 → 确认 → 生成可复跑命令 → 执行。
 *
 * 两条铁律：
 * 1. **非交互环境绝不提问**（stdin 不是 TTY 就直接报缺哪些参数）——
 *    nx-kv 的 CLI 主要被 agent 驱动，提问会把 agent 会话挂死。
 * 2. 执行仍走正常通道：向导只负责把参数凑齐，校验与渲染一处都不重写。
 *
 * prompts 可注入：测试要断言「非交互时一次都没问」——注入假实现，
 * 断言它的 text/select/confirm 一次都没被调用（真调用会把 CI 挂住，
 * 那样守门禁就变成「靠超时失败」，等于没守）。
 */
export async function runWizard(
  cmd: AnyAction,
  tail: string[],
  opts: { json: boolean; xml: boolean },
  injected?: Prompts,
): Promise<void> {
  if (opts.json) {
    throw badInput('向导模式与 --json 互斥：向导要交互式终端；要结构化输出请直接传参');
  }
  if (!isZodAction(cmd)) {
    throw badInput(`向导模式只支持业务命令（zod 入参契约）：${cmd.id}`);
  }

  // 只有**真的要问**时才要求终端。参数齐备的命令（health 这类）在 CI 里
  // 也该能跑——没问什么就不该拦。
  const missing = process.stdin.isTTY ? [] : describeMissing(cmd, tail);
  if (missing.length) {
    throw badInput(
      `向导模式需要交互式终端（stdin 不是 TTY）。` +
        `缺失参数: ${missing.join('、')}；请显式传参。`,
    );
  }

  const { resolveWithWizard } = await import('./wizard/index.js');
  const prompts = injected ?? (await import('./wizard/prompts.js')).clackPrompts;
  const outcome = await resolveWithWizard(cmd, tail, prompts);
  if (outcome.status === 'cancelled') {
    process.exitCode = 1;
    return;
  }
  if (outcome.status === 'print-only') {
    // 只看命令：打印完就收工，不执行。
    return;
  }

  // 生成的 token 就是执行用的 token：同一份输入、同一套校验、同一处渲染。
  const input = parseZodChannel(cmd as ZodBoundAction, outcome.tokens);
  const data = await cmd.run!(input, { transport: 'cli' });
  await emit(cmd, data, opts.json, input, opts.xml);
}

function parseLegacyChannel(cmd: AnyAction, tail: readonly string[]): Record<string, unknown> {
  const bools = booleanNamesOf(cmd);
  const { positionals, flags } = scanTokens(tail, bools);
  assertKnownFlags(flags, cmd);
  const input = { ...mapPositionals(positionals, argSpecsOf(cmd)), ...flags };
  return applySpec(cmd, input);
}

/** 全项目唯一 CLI 实例（与 registry 单例配套）。 */
export const cliApp = new CliApp(registry);

// 兼容入口：bin/kv.mjs 与既有调用方都用它。
export async function runCli(argv: string[]): Promise<void> {
  return cliApp.run(argv);
}

// ---- 直接运行本文件时进入 CLI ----
// dev：`node --import tsx src/runtime/cli.ts ...`（改码即跑，无需构建）；
// prod：bin/kv.mjs 调 runCli，argv[1] 是 bin → 此处不重复执行；被 import 时不触发。
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runCli(process.argv.slice(2)).catch((err) => {
    console.error(err && err.stack ? err.stack : String(err));
    process.exitCode = 1;
  });
}
