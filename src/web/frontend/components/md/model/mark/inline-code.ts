// 行内代码（镜像 milkdown preset-commonmark mark/inline-code）。
// 内容只做转义，不再套任何行内规则——walker 只对 text 节点套扩展，天然跳过此处。
import type { InlineCode } from 'mdast';
import { esc, type RenderCtx } from '../types.js';

export function renderInlineCode(node: InlineCode, _ctx: RenderCtx): string {
  return `<code>${esc(node.value)}</code>`;
}
