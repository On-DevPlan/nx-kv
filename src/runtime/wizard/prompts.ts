// 交互层：@clack/prompts 的薄适配 + 一个可注入的接口。
//
// 接口存在的唯一理由是**可测**：真实交互需要 TTY，CI 里没有。
// 流程函数只认这个接口，测试注入假实现，于是「问什么、答什么、最后跑什么」
// 整套流程能在无终端的环境里被断言。
import { confirm, intro, isCancel, note, outro, select, text } from '@clack/prompts';

/**
 * clack 的输入输出。类型从 @clack/prompts 的签名**反推**，不直接 import node:stream——
 * 直接 import 会让「这个文件属于哪个 tsconfig 项目」变成 IDE 里的玄学（类型报不出来，
 * 而 tsc 又是好的）。
 */
type ClackIO = Pick<Parameters<typeof text>[0], 'input' | 'output'>;

export interface TextOptions {
  message: string;
  placeholder?: string;
  initialValue?: string;
  validate?: (value: string | undefined) => string | undefined;
}

export interface SelectOptions {
  message: string;
  options: { value: string; label: string; hint?: string }[];
  initialValue?: string;
}

export interface ConfirmOptions {
  message: string;
  initialValue?: boolean;
}

/** 向导用到的交互动作。返回 CANCEL 符号表示用户按了 Ctrl+C。 */
export interface Prompts {
  text(o: TextOptions): Promise<string | symbol>;
  select(o: SelectOptions): Promise<string | symbol>;
  confirm(o: ConfirmOptions): Promise<boolean | symbol>;
  isCancel(v: unknown): boolean;
  intro(title: string): void;
  outro(message: string): void;
  note(message: string, title?: string): void;
}

/** 真实实现。 */
export const clackPrompts: Prompts = makeClackPrompts();

/**
 * 带指定输入输出的真实实现。
 *
 * io 是为了让**真的 @clack/prompts** 能在测试里跑：喂一条内存流当键盘，
 * 于是「适配器传参对不对」这件事有测试兜着，而不是只靠手点终端验。
 */
export function makeClackPrompts(io?: ClackIO): Prompts {
  const common = io ? { input: io.input, output: io.output } : {};
  return {
    text: (o) => text({ ...common, ...o }),
    select: (o) => select({ ...common, ...o }),
    confirm: (o) => confirm({ ...common, ...o }),
    isCancel,
    intro: (m) => intro(m, common),
    outro: (m) => outro(m, common),
    note: (m, t) => note(m, t, common),
  };
}
