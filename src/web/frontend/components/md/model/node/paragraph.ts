// 段落（镜像 milkdown preset-commonmark node/paragraph）。
// 行内内容交给 ctx.inline；软换行在 text 值里（ext.ts 的 renderTextValue 换 <br>）。
import type { Paragraph } from 'mdast';
import type { RenderCtx } from '../types.js';

export function renderParagraph(node: Paragraph, ctx: RenderCtx): string {
  return `<p>${ctx.inline(node.children)}</p>`;
}
