// 指令模板渲染 —— Handlebars 4.x 的薄封装（core 层）。
//
// 选 Handlebars：同步渲染、原生 #if/#each、noEscape 可关 HTML 转义（提示词是给
// agent 读的纯文本，绝不能把 &、<、" 变成实体）、零重依赖。
// 语法只允许这一套：取值 {{task.id}}、条件 {{#if}}…{{else}}…{{/if}}、循环 {{#each}}；
// 旧闸门 / 旧占位符 / 旧别名一律不兼容、不自动改写——保存校验直接拒绝，运行期
// 遇到由调用方回落该区块内置模板并写 renderWarnings（一条坏模板不该让整个队列
// 停摆，但问题必须在返回载荷 / 预览里可见）。
// 单遍渲染不变：插入值是数据，正文里的 {{...}} 逐字保留。
// 时间格式化与 timegoal 的 fmtDur / renderCheck 措辞对齐——core 不能 import 模块，故本地实现。
import Handlebars from 'handlebars';

// 独立环境：不改全局 Handlebars 实例，避免与其它潜在用法互相污染。
const HB = Handlebars.create();
// 关掉库内日志：原型链取值被拒时会打 error 级提示，那会污染 CLI 的 JSON 输出；
// 我们自己的渲染告警走 renderWarnings（结构化、可控）。
// （@types/handlebars 把 logger.level 标成 number，运行期收字符串，这里按实际 API 走。）
(HB.logger as unknown as { level: string }).level = 'silent';

const COMPILE_OPTS = { noEscape: true, strict: false };
const CACHE_MAX = 256;
const cache = new Map<string, HandlebarsTemplateDelegate>();

// ---- 模板 helper（#90）----------------------------------------------------------
//
// 自带一套而不引 handlebars-helpers：那套 100+ helper 拖一堆依赖（还带 lodash），
// 这里只需要「比较 / 逻辑 / 数值 / 串 / 时间」五小类；命名仍沿用社区习惯，写模板
// 的人不用记新方言。
//
// 三条边界约定：
//   1. **绝不抛错**——任何 helper 出问题都只影响它自己那一小段输出，不拖垮整份渲染；
//   2. **数值失败可见**——数值类拿不到有限数时输出 `NaN`（模板里一眼能看见），
//      比较类拿不到数一律 `false`（条件分支安全地走 else）；
//   3. **零值语义照 JS**——除零得 `Infinity` / `-Infinity` / `NaN`，`mod` 负数照 JS。
//
// 用法：`{{gte goal.elapsedSec 1800}}`、`{{#if (and goal.check (lt goal.remainingSec 300))}}`、
// `{{percent goal.elapsedSec goal.durationSec}}`（0 位小数）、`{{percent a b 1}}`（1 位）。

/** 数字归一：有限数 → 数；否则 null（区分「0」与「拿不到」）。 */
function toNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const s = String(v ?? '').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** 数值输出：有限数原样字符串（-0 归一成 0）；Infinity 照 JS 语义；拿不到数 → 可见的 `NaN`。 */
function numOut(n: number): string {
  if (Number.isNaN(n)) return 'NaN';
  if (!Number.isFinite(n)) return n > 0 ? 'Infinity' : '-Infinity';
  return String(Object.is(n, -0) ? 0 : n);
}

/** 可预测的相等：两边都能当数就按数比，否则按字符串比。 */
function looseEq(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const na = toNum(a);
  const nb = toNum(b);
  if (na !== null && nb !== null) return na === nb;
  return String(a) === String(b);
}

/** 折叠末尾多余的 0：1.50 → 1.5、2.00 → 2。 */
function fixed(n: number, digits: unknown): string {
  const d = Math.max(0, Math.min(20, Math.trunc(toNum(digits) ?? 0)));
  const s = n.toFixed(d);
  return d > 0 ? String(Number(s)) : s;
}

// helper 都可能收到 Handlebars 的任意运行期值；入参一律 unknown，输出 string|boolean|number。
type HelperFn = (...args: unknown[]) => unknown;

const HELPER_DEFS: Record<string, HelperFn> = {
  // —— 比较（返回布尔；拿不到数 → false，保证 {{#if}} 走 else）——
  eq: (a, b) => looseEq(a, b),
  ne: (a, b) => !looseEq(a, b),
  gt: (a, b) => {
    const x = toNum(a);
    const y = toNum(b);
    return x !== null && y !== null && x > y;
  },
  gte: (a, b) => {
    const x = toNum(a);
    const y = toNum(b);
    return x !== null && y !== null && x >= y;
  },
  lt: (a, b) => {
    const x = toNum(a);
    const y = toNum(b);
    return x !== null && y !== null && x < y;
  },
  lte: (a, b) => {
    const x = toNum(a);
    const y = toNum(b);
    return x !== null && y !== null && x <= y;
  },
  // 闭区间：min ≤ v ≤ max（min > max 时恒 false，不自动翻转）
  between: (v, min, max) => {
    const x = toNum(v);
    const lo = toNum(min);
    const hi = toNum(max);
    return x !== null && lo !== null && hi !== null && x >= lo && x <= hi;
  },

  // —— 逻辑（参数由 wrapper 剥掉 options 后原样传入，对象也按真值参与）——
  and: (...args: unknown[]) => args.every(Boolean),
  or: (...args: unknown[]) => args.some(Boolean),
  not: (v) => !v,

  // —— 数值（失败 → 可见的 NaN）——
  add: (...args: unknown[]) => {
    const nums = args.map(toNum);
    if (nums.some((n) => n === null)) return 'NaN';
    return numOut(nums.reduce<number>((s, n) => s + (n as number), 0));
  },
  sub: (a, ...rest: unknown[]) => {
    const nums = [a, ...rest].map(toNum);
    if (nums.some((n) => n === null)) return 'NaN';
    return numOut(nums.slice(1).reduce<number>((s, n) => s - (n as number), nums[0] as number));
  },
  mul: (...args: unknown[]) => {
    const nums = args.map(toNum);
    if (nums.some((n) => n === null)) return 'NaN';
    return numOut(nums.reduce<number>((s, n) => s * (n as number), 1));
  },
  // 除零照 JS：x/0 → Infinity / -Infinity；0/0 → NaN
  div: (a, b) => {
    const x = toNum(a);
    const y = toNum(b);
    if (x === null || y === null) return 'NaN';
    return numOut(x / y);
  },
  mod: (a, b) => {
    const x = toNum(a);
    const y = toNum(b);
    if (x === null || y === null) return 'NaN';
    return numOut(x % y);
  },
  round: (v, digits = 0) => {
    const n = toNum(v);
    if (n === null) return 'NaN';
    const d = Math.max(0, Math.min(20, Math.trunc(toNum(digits) ?? 0)));
    const f = 10 ** d;
    return numOut(Math.round(n * f) / f);
  },
  floor: (v) => {
    const n = toNum(v);
    return n === null ? 'NaN' : numOut(Math.floor(n));
  },
  ceil: (v) => {
    const n = toNum(v);
    return n === null ? 'NaN' : numOut(Math.ceil(n));
  },
  // percent(part, total, digits=0)：part 占总量的百分比；total 为 0 / 非数 → NaN
  // （百分比里的「∞%」没有意义，这里刻意不走 JS 的除零语义，输出可见的 NaN）
  percent: (part, total, digits = 0) => {
    const p = toNum(part);
    const t = toNum(total);
    if (p === null || t === null || t === 0) return 'NaN';
    return fixed((p / t) * 100, digits);
  },
  // ratio(part, total, digits=2)：比例（不做 ×100）；total 为 0 → NaN（与 percent 同口径）
  ratio: (part, total, digits = 2) => {
    const p = toNum(part);
    const t = toNum(total);
    if (p === null || t === null || t === 0) return 'NaN';
    return fixed(p / t, digits);
  },
  // clamp(v, min, max)：把 v 夹进 [min, max]；非数 → NaN
  clamp: (v, min, max) => {
    const x = toNum(v);
    const lo = toNum(min);
    const hi = toNum(max);
    if (x === null || lo === null || hi === null) return 'NaN';
    return numOut(Math.min(Math.max(x, lo), hi));
  },

  // —— 字符串 ——
  includes: (haystack, needle) => {
    if (haystack == null) return false;
    const h: unknown = Array.isArray(haystack) ? haystack : String(haystack);
    return Array.isArray(h) ? h.some((x) => looseEq(x, needle)) : (h as string).includes(String(needle ?? ''));
  },
  // 字符串 / 数组的长度；null / 数字等拿不到长度 → 0（模板里可直接当数比）
  length: (v) => {
    if (v == null) return 0;
    if (typeof v === 'string' || Array.isArray(v)) return v.length;
    return String(v).length;
  },
  // default(v, fallback)：v 为空（null / undefined / 空串 / 空数组）时给兜底文本
  default: (v, fallback = '') => {
    if (v == null) return fallback;
    if (typeof v === 'string' && !v.trim()) return fallback;
    if (Array.isArray(v) && v.length === 0) return fallback;
    return v;
  },
  // ellipsis(text, head=10, tail=10)：长文只留首尾各 head/tail 个字，中间用 `...` 表示。
  // 用于历史轮的 ack（AI 的完成总结）：那是「上一轮做到哪」的定位信息，不是要复用的正文，
  // 整篇带进提示词只会让错误反馈继续占上下文。空白（含换行）先压成单空格——
  // 否则截断会切在多行总结的行中间；按码点切，不劈开代理对。
  ellipsis: (text, head = 10, tail = 10) => {
    const s = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    const chars = Array.from(s);
    const h = Math.max(0, Math.trunc(toNum(head) ?? 10));
    const t = Math.max(0, Math.trunc(toNum(tail) ?? 10));
    if (chars.length <= h + t) return s;
    return `${chars.slice(0, h).join('')}...${chars.slice(chars.length - t).join('')}`;
  },

  // —— 时间 ——
  // 秒 → 人话（与交付文本里的「剩余 / 已过」同一套措辞）
  formatDuration: (sec) => formatDuration(sec),
  // checksLeft(remainingSec, checks)：按之前各轮 check 之间的最长间隔估算还差几次（向上取整）。
  // 只取相邻两次 check 的 elapsedSec 差；不足两次 check 或间隔 < 600s（与「10 分钟内重复检查」同阈值，
  // 含领取后立刻 check 的首轮）都不算有效节奏 → NaN，模板整行不出，避免算出上千次把 agent 逼去刷 check。
  checksLeft: (remainingSec, checks) => {
    const remaining = toNum(remainingSec);
    if (remaining === null || !Array.isArray(checks) || checks.length < 2) return 'NaN';
    const secs = checks.map((c) => toNum((c as { elapsedSec?: unknown } | null)?.elapsedSec));
    if (secs.some((n) => n === null)) return 'NaN';
    let gap = 0;
    for (let i = 1; i < secs.length; i++) {
      const d = (secs[i] as number) - (secs[i - 1] as number);
      if (d >= 600) gap = Math.max(gap, d);
    }
    if (!(gap > 0)) return 'NaN';
    if (remaining <= 0) return '0';
    return numOut(Math.ceil(remaining / gap));
  },

  // —— XML 块（提示词结构化）——
  // 段落内部再分块用：`<tag>\n正文\n</tag>`；正文为空 → 空串（不印空标签，
  // 让「这一轮没有 ack」这类可选块整块消失，而不是留一对空壳给 agent 猜）。
  // tag 必须是合法标签名（与插件 tag 同一套判据）——非法直接空串：
  // 模板是用户可改的，坏 tag 会把整份 XML 结构撑破，比不出块更糟。
  // 属性不由本 helper 负责：外层标签在模板里手写（`{{xmlBlock "text" text}}` 嵌在里面）。
  xmlBlock: (tag, text) => {
    const t = String(tag ?? '').trim();
    if (!/^[A-Za-z][\w.-]*$/.test(t)) return '';
    const body = String(text ?? '').trim();
    return body ? `<${t}>\n${body}\n</${t}>` : '';
  },
};

/** 已注册的 helper 名（文档 / 测试 / 设置页速查共用）。 */
export const TEMPLATE_HELPERS: string[] = Object.keys(HELPER_DEFS);

// 统一包一层 try/catch：任何 helper 自身异常都退化成可见兜底，不拖垮整份渲染（#90 约束）
for (const [name, fn] of Object.entries(HELPER_DEFS)) {
  HB.registerHelper(name, (...args: unknown[]) => {
    try {
      // Handlebars 会把 options 对象塞在最后一个参数里
      const plain = args.length && typeof args[args.length - 1] === 'object' && args[args.length - 1] !== null
        ? args.slice(0, -1)
        : args;
      return fn(...plain);
    } catch {
      return 'NaN';
    }
  });
}


// 旧语法识别（不兼容、不迁移）：只允许 `{{#if}}` / `{{#each}}` 两种块；旧纯文本
// 占位符（服务端曾拼好的多行字符串 / 旧同步摘要 / 旧包装内容）一并拒绝。
const ALLOWED_BLOCKS = new Set(['if', 'each']);
const LEGACY_PLACEHOLDERS = new Set([
  'group.peers',
  'repo.docs',
  'group.docs',
  'attach.list',
  'groups',
  'attach.sync',
  'attach.syncText',
  'attach.syncSummary',
  'block.content',
]);

function legacySyntaxError(template: unknown): string | null {
  const src = String(template ?? '');
  const blockRe = /\{\{\s*([#/^])\s*([A-Za-z_$][\w$-]*)/g;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(src))) {
    const sigil = m[1] ?? '';
    const name = m[2] ?? '';
    if (ALLOWED_BLOCKS.has(name) && sigil !== '^') continue;
    if (sigil === '^') {
      return `不支持反向区块 {{^${name}}}；请改用 {{#if 变量}}…{{else}}…{{/if}}`;
    }
    return `旧区块语法 {{${sigil}${name}}} 已废弃；请改用 {{#if 变量}}…{{/if}} 或 {{#each 列表}}…{{/each}}`;
  }
  const mustacheRe = /\{\{\s*([^{}#/^!>&][^{}]*?)\s*\}\}/g;
  while ((m = mustacheRe.exec(src))) {
    const name = (m[1] ?? '').trim();
    if (/^else\b/.test(name)) continue;
    if (LEGACY_PLACEHOLDERS.has(name) || /^attach\.sync/.test(name)) {
      const isSync = name === 'attach.sync' || name === 'attach.syncText' || name === 'attach.syncSummary' || /^attach\.sync\./.test(name);
      const hint = isSync
        ? '附件只在本机（本机附件仓），不再有云端同步汇总；单条附件可达性看 file.localPath / file.exists'
        : '列表请改用 {{#each 列表}}…{{/each}}，对象请直接取子字段';
      return `旧占位符 {{${name}}} 已废弃；${hint}`;
    }
  }
  return null;
}

function compiledOf(src: string): HandlebarsTemplateDelegate {
  let fn = cache.get(src);
  if (fn) return fn;
  fn = HB.compile(src, COMPILE_OPTS);
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(src, fn);
  return fn;
}

/** 模板校验结果：ok=false 时 error 是给人看的中文提示。 */
export type TemplateValidation = { ok: true } | { ok: false; error: string };

/**
 * 编译校验（保存模板前调用）。
 * 先拒绝旧语法（明确提示改用 #if / #each），再用 precompile 查 Handlebar 语法错误。
 */
export function validateTemplate(template: unknown): TemplateValidation {
  const legacy = legacySyntaxError(template);
  if (legacy) return { ok: false, error: legacy };
  try {
    // 必须用 precompile：compile() 返回的是惰性模板函数，语法错误要等首次调用才抛。
    HB.precompile(String(template ?? ''), COMPILE_OPTS);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error).message || e).replace(/\s+/g, ' ').trim() };
  }
}

/**
 * 渲染模板为一条文本。
 * 旧语法 / 语法错误 / 运行期异常都会抛出——调用方按「回落该区块内置模板 + 告警」
 * 处理，绝不静默，也绝不让旧语法按旧语义生效。
 * @param ctx 共享入参列表
 */
export function renderInstruction(template: unknown, ctx: unknown = {}): string {
  const src = String(template ?? '');
  if (!src) return '';
  const legacy = legacySyntaxError(src);
  if (legacy) throw new Error(legacy);
  const out = compiledOf(src)(ctx as object);
  return out.trim();
}

/** 秒 → 人话："2 天" / "1.5 小时" / "90 分钟" / "45 秒"（与 timegoal fmtDur 同风格）。 */
export function formatDuration(sec: unknown): string {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (s >= 86400) return `${(s / 86400).toFixed(s % 86400 ? 1 : 0)} 天`;
  if (s >= 3600) return `${(s / 3600).toFixed(s % 3600 ? 1 : 0)} 小时`;
  if (s >= 60) return `${(s / 60).toFixed(s % 60 ? 1 : 0)} 分钟`;
  return `${s} 秒`;
}

/** 目标时间状态："剩余 X" | "已到点" | "已到点（已超时 X）"（措辞对齐 timegoal renderCheck）。 */
export function formatGoalTiming({ reached, remainingSec, overtimeSec }: { reached?: boolean; remainingSec?: unknown; overtimeSec?: unknown } = {}): string {
  if (!reached) return `剩余 ${formatDuration(remainingSec)}`;
  const over = Math.max(0, Math.floor(Number(overtimeSec) || 0));
  return over > 0 ? `已到点（已超时 ${formatDuration(over)}）` : '已到点';
}
