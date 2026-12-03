// CLI 参数扫描与映射（纯函数）——cli.ts 与向导层共用同一份。
//
// 「布尔 flag 不吞下一个 token」「`--` 之后全是位置参数」「`---` 开头是正文不是 flag」
// 这些规则一旦分叉，向导生成的命令就会和手工敲的命令解析出不同结果。
// 所以扫描器只此一份，两边都从这里取。
//
// 这里只做「token → 字段名」的映射，**不做归一化与校验**：
// 归一化在 normalizeCliValue，校验在 zod。向导层要在校验之前先知道
// 「用户已经给了哪些参数」，才好只问缺的那些。
import { APP_NAME } from '../core/paths.js';
import { badInput } from '../core/errors.js';
import { flagSpecsOf, usageOf, type AnyAction } from './spec.js';
import type { FieldDesc } from './zod-bridge.js';

/** 「像 flag」的 token：-- 后跟字母/数字才算。 */
export function looksLikeFlag(tok: unknown): boolean {
  return /^--[A-Za-z0-9]/.test(String(tok ?? ''));
}

/** 布尔 flag 的名字集合：解析器据此决定要不要吃掉下一个 token 当值。 */
export function booleanNamesOf(cmd: AnyAction): Set<string> {
  const names = new Set(
    flagSpecsOf(cmd)
      .filter((f) => (f.type || 'string') === 'boolean')
      .map((f) => f.name),
  );
  if (cmd.channel === 'zod') {
    for (const f of (cmd.fields || []) as FieldDesc[]) {
      if (!f.positional && f.kind === 'boolean') names.add(f.name);
    }
  }
  return names;
}

export interface ScanResult {
  positionals: string[];
  flags: Record<string, unknown>;
}

/** 解析剩余 token：位置参数与 flag 分流。 */
export function scanTokens(rest: readonly string[], bools: Set<string>): ScanResult {
  const positionals: string[] = [];
  const flags: Record<string, unknown> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === '--') {
      positionals.push(...rest.slice(i + 1));
      break;
    }
    if (!looksLikeFlag(a)) {
      positionals.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    if (eq > 2) {
      flags[a.slice(2, eq)] = a.slice(eq + 1);
      continue;
    }
    const key = a.slice(2);
    const next = rest[i + 1];
    if (!bools.has(key) && next !== undefined && !looksLikeFlag(next)) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return { positionals, flags };
}

/** 位置参数按声明顺序映射成具名输入；末尾声明 { rest: true } 的收集剩余全部。 */
export function mapPositionals(
  positionals: readonly string[],
  specs: readonly { name: string; required: boolean; rest?: boolean }[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let i = 0;
  for (const spec of specs) {
    if (spec.rest) {
      out[spec.name] = positionals.slice(i);
      i = positionals.length;
      break;
    }
    if (positionals[i] !== undefined) out[spec.name] = positionals[i];
    i++;
  }
  if (i < positionals.length) {
    throw badInput(`多余的参数: ${positionals.slice(i).join(' ')}（用法见 ${APP_NAME} help）`);
  }
  return out;
}

/** token → 字段名 的映射结果。raw 里是**未归一化**的原始值。 */
export interface TokenMap {
  raw: Record<string, unknown>;
  /** 用户确实给了值的字段名（含位置参数与 flag）。 */
  provided: Set<string>;
}

/**
 * zod 通道的 token 映射：位置参数按 fields 的 positional 顺序消费，restArg 收剩余全部。
 * 与 cli.ts 的 parseZodChannel 同源——它只差最后一步「归一化 + 校验」，
 * 向导层要先看 provided，所以把映射单独拆出来。
 */
export function mapZodTokens(
  cmd: AnyAction,
  positionals: readonly string[],
  flags: Record<string, unknown>,
): TokenMap {
  const fields = (cmd.fields || []) as FieldDesc[];
  const raw: Record<string, unknown> = {};
  const provided = new Set<string>();
  const usage = usageOf(cmd);

  const positionalFields = fields.filter((f) => f.positional);
  const restCount = cmd.restArg ? 1 : 0;
  if (positionals.length > positionalFields.length + restCount) {
    throw badInput(
      `多余的参数: ${positionals.slice(positionalFields.length + restCount).join(' ')}（用法: ${usage}）`,
    );
  }

  positionalFields.forEach((f, i) => {
    const v = positionals[i];
    if (v !== undefined) {
      raw[f.name] = v;
      provided.add(f.name);
    }
  });
  if (cmd.restArg) {
    raw[cmd.restArg] = positionals.slice(positionalFields.length);
    if (positionals.length > positionalFields.length) provided.add(cmd.restArg);
  }
  for (const [k, v] of Object.entries(flags)) {
    const f = fields.find((x) => x.name === k);
    if (!f) throw badInput(`未知参数 --${k}（用法: ${usage}）`);
    // 裸 flag（后面没跟值）落到值类型字段上：现在就报「需要提供值」。
    // 这个判断必须夹在**本 flag 的名字检查之后、下一个 flag 的检查之前**——
    // 否则 `--desc --x` 会报「未知参数 --x」，而用户明明是想给 --desc 传值。
    if (v === true && f.kind !== 'boolean') throw badInput(`参数 --${k} 需要提供值`);
    raw[k] = v;
    provided.add(k);
  }
  return { raw, provided };
}
