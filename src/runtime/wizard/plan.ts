// 向导的**计划**：该问什么、怎么问、缺什么。
//
// 全部纯函数——不碰终端、不读 stdin。交互在 prompts.ts，编排在 index.ts。
// 计划完全由 action 的入参声明（fields）推导：声明里没有的东西，向导也问不出来。
//
// 这样做的取舍：向导只覆盖「必填参数」这一层，语义判定（哪些参数真该由人给）
// 交给声明本身；命令特有的复杂入参仍需手工传参，向导不猜。
import type { FieldDesc } from '../zod-bridge.js';
import type { WizardHint } from '../action-decorator.js';
import type { AnyAction } from '../spec.js';
import { booleanNamesOf, mapZodTokens, scanTokens } from '../args.js';

/** 一道题：问哪个字段、问成什么样。 */
export interface WizardQuestion {
  field: FieldDesc;
  /** 提问正文：字段名 + 一句话说明。 */
  message: string;
  /** 输入框里的灰字提示。 */
  placeholder?: string;
  /** enum 字段的候选项。 */
  options?: { value: string; label: string }[];
  /** 修改已有值时的初值。 */
  initial?: string;
}

/** 说明太长时截一句：提示语是给人读的，提问框放不下整段文档。 */
export function shortHint(hint: string | undefined): string | undefined {
  if (!hint) return undefined;
  const cut = hint.search(/[。；;]/);
  const head = cut > 0 ? hint.slice(0, cut) : hint;
  return head.length > 48 ? head.slice(0, 48) + '…' : head;
}

/** 字段的提问正文：`<name> — <说明>`。 */
export function messageOf(field: FieldDesc): string {
  const hint = shortHint(field.hint);
  return hint ? `${field.name} — ${hint}` : field.name;
}

/** enum 字段的候选项（声明里的 enumValues 就是权威）。 */
export function optionsOf(field: FieldDesc): { value: string; label: string }[] | undefined {
  if (field.kind !== 'enum' || !field.enumValues?.length) return undefined;
  return field.enumValues.map((v) => ({ value: v, label: v }));
}

/**
 * 该问的题：**必填**且用户还没给的字段。
 * 「命令行给了参数就不问」——已给的（provided）一律不问。
 *
 * `hint` 是命令自己的开口（见 action-decorator 的 WizardHint）：ask 里的字段
 * 即使不是必填也问；skipIfProvided 里的字段给了就不问（`--file` 给了就别问正文）。
 */
export function questionsFor(
  fields: readonly FieldDesc[],
  provided: ReadonlySet<string>,
  hint?: WizardHint,
): WizardQuestion[] {
  const out: WizardQuestion[] = [];
  for (const f of fields) {
    if (provided.has(f.name)) continue;
    const hinted = hint?.ask?.includes(f.name) ?? false;
    if (!hinted && !f.required) continue;
    if (hinted && hint?.skipIfProvided?.some((n) => provided.has(n))) continue;
    out.push({
      field: f,
      message: messageOf(f),
      placeholder: shortHint(f.hint),
      options: optionsOf(f),
    });
  }
  return out;
}

/**
 * 可修改的字段：问过的 + 用户自己给过的。
 * 回看/修改这一步要让用户能改任何一项，而不只改刚问出来的那些。
 */
export function editableFields(
  fields: readonly FieldDesc[],
  provided: ReadonlySet<string>,
  asked: readonly string[],
): FieldDesc[] {
  const editable = new Set<string>([...provided, ...asked]);
  return fields.filter((f) => editable.has(f.name));
}

/** 按字段 kind 给输入框加校验：空值不算数，数字/键值对各有各的形状。 */
export function validateFor(field: FieldDesc): (value: string | undefined) => string | undefined {
  return (value: string | undefined): string | undefined => {
    const v = String(value ?? '').trim();
    if (v === '') return '不能为空';
    if (field.kind === 'number' && !Number.isFinite(Number(v))) return '必须是数字';
    if (field.kind === 'kv' && !v.includes('=')) return '需要 key=value 形式';
    return undefined;
  };
}

/** 缺哪些必填参数（非交互环境报错时用：告诉调用方该补什么）。 */
export function describeMissing(cmd: AnyAction, tail: readonly string[]): string[] {
  const fields = (cmd.fields || []) as FieldDesc[];
  if (!fields.length) return [];
  const { positionals, flags } = scanTokens(tail, booleanNamesOf(cmd));
  const { provided } = mapZodTokens(cmd, positionals, flags);
  // 用**同一个** questionsFor：非交互时报的「缺哪些」与向导会「问哪些」必须一致，
  // 否则会出现「说有缺失、进去却一个都不问」。
  return questionsFor(fields, provided, cmd.wizard).map((q) => q.field.name);
}
