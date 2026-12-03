// 向导编排：解析已有参数 → 只问缺的 → 回看/修改 → 确认 → 生成可复跑命令。
//
// 流程只返回**最终 token 数组**，不执行命令：执行仍走 cli.ts 的正常通道
// （同一份 zod 校验、同一个 run、同一个 render）。于是「屏幕上显示的那条命令」
// 与「实际执行的那条命令」是同一份 token，不存在两处各拼一遍的可能。
import { booleanNamesOf, mapZodTokens, scanTokens } from '../args.js';
import { cliPathsOf, type AnyAction } from '../spec.js';
import type { FieldDesc } from '../zod-bridge.js';
import {
  editableFields,
  messageOf,
  optionsOf,
  questionsFor,
  shortHint,
  validateFor,
  type WizardQuestion,
} from './plan.js';
import { buildTokens, renderCommand, renderReview, reviewEntries } from './render.js';
import type { Prompts } from './prompts.js';

export interface WizardOutcome {
  status: 'resolved' | 'cancelled' | 'print-only';
  /** resolved 时有效：最终 token（位置参数在前、flag 在后）。 */
  tokens: string[];
  /** 最终参数值（回看与调试用）。 */
  values: Record<string, unknown>;
}

/** 命令的主路径（如 ['localtask','add']）。 */
export function pathOf(cmd: AnyAction): string[] {
  const paths = cliPathsOf(cmd);
  return paths[0] ? [...paths[0]] : [];
}

/**
 * 走一遍向导，把命令解析到「可以执行」为止。
 *
 * 取消（Ctrl+C）返回 status='cancelled'，由调用方决定退出码——向导自己不吞。
 */
export async function resolveWithWizard(
  cmd: AnyAction,
  tail: readonly string[],
  prompts: Prompts,
): Promise<WizardOutcome> {
  const fields = (cmd.fields || []) as FieldDesc[];
  const bools = booleanNamesOf(cmd);
  const { positionals, flags } = scanTokens(tail, bools);
  const { raw, provided } = mapZodTokens(cmd, positionals, flags);

  const values: Record<string, unknown> = { ...raw };
  const questions = questionsFor(fields, provided, cmd.wizard);

  // 参数齐备就不问：向导是「缺什么问什么」，不是「每次都走一遍表单」。
  if (!questions.length) {
    return { status: 'resolved', tokens: buildTokens(cmd, values), values };
  }

  prompts.intro(`nx-kv 向导 · ${pathOf(cmd).join(' ')}`);
  const asked = new Set<string>();

  for (const q of questions) {
    const v = await askField(prompts, q);
    if (prompts.isCancel(v)) return cancelled(prompts);
    values[q.field.name] = v;
    asked.add(q.field.name);
  }

  // 回看 / 修改 / 执行
  let printOnly = false;
  for (;;) {
    prompts.note(renderReview(reviewEntries(fields, values, asked)), '参数确认');
    const choice = await prompts.select({
      message: '下一步？',
      options: [
        { value: 'run', label: '执行', hint: '按生成的那条命令运行' },
        { value: 'edit', label: '修改某项' },
        { value: 'print', label: '只看命令', hint: '打印出来，不执行' },
        { value: 'cancel', label: '取消' },
      ],
    });
    if (prompts.isCancel(choice) || choice === 'cancel') return cancelled(prompts);
    if (choice === 'print') {
      printOnly = true;
      break;
    }
    if (choice !== 'edit') break;

    const editable = editableFields(fields, provided, [...asked]);
    const target = await prompts.select({
      message: '改哪一项？',
      options: editable.map((f) => ({ value: f.name, label: f.name, hint: shortHint(f.hint) })),
    });
    if (prompts.isCancel(target)) return cancelled(prompts);

    const field = editable.find((f) => f.name === target);
    if (!field) continue;
    const v = await askField(prompts, questionFor(field, values[field.name]));
    if (prompts.isCancel(v)) return cancelled(prompts);
    values[field.name] = v;
    asked.add(field.name);
  }

  const tokens = buildTokens(cmd, values);
  const command = renderCommand(pathOf(cmd), tokens);
  if (printOnly) {
    prompts.outro('命令（未执行）：' + command);
    return { status: 'print-only', tokens, values };
  }
  prompts.outro('将执行：' + command);
  return { status: 'resolved', tokens, values };
}

function cancelled(prompts: Prompts): WizardOutcome {
  prompts.outro('已取消（未执行任何操作）');
  return { status: 'cancelled', tokens: [], values: {} };
}

/** 由字段与当前值拼出一道题（修改时用）。 */
function questionFor(field: FieldDesc, current: unknown): WizardQuestion {
  return {
    field,
    message: messageOf(field),
    placeholder: shortHint(field.hint),
    options: optionsOf(field),
    initial: current === undefined || current === null ? undefined : String(current),
  };
}

/** 按字段 kind 选一种问法：枚举给候选，布尔给的是/否，其余给输入框。 */
async function askField(prompts: Prompts, q: WizardQuestion): Promise<unknown> {
  const f = q.field;

  if (q.options?.length) {
    const initial = q.initial !== undefined && q.options.some((o) => o.value === q.initial) ? q.initial : undefined;
    return prompts.select({ message: q.message, options: q.options, initialValue: initial });
  }
  if (f.kind === 'boolean') {
    return prompts.confirm({
      message: q.message,
      initialValue: q.initial === undefined ? true : q.initial === 'true',
    });
  }
  return prompts.text({
    message: q.message,
    placeholder: q.placeholder,
    initialValue: q.initial,
    validate: validateFor(f),
  });
}
