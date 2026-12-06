// 标题 h1–h6（镜像 milkdown preset-commonmark node/heading，HEADING_LEVELS = [1..6]）。
// 锚点 id 供右侧滚动目录跳转；目录本身只收 1–3 级（extractMdHeadings 的取舍）。
import type { Heading } from 'mdast';
import { headingAnchorId } from '../heading-id.js';
import { esc, type RenderCtx } from '../types.js';

/** 标题的纯文本值（锚点 id 用），phrasing 拍平取 text。 */
export function headingTextOf(node: Heading): string {
  return node.children
    .map((c) => (c.type === 'text' || c.type === 'inlineCode' ? c.value : ''))
    .join('')
    .trim();
}

export function renderHeading(node: Heading, ctx: RenderCtx): string {
  const level = Math.min(6, Math.max(1, node.depth));
  const id = headingAnchorId(headingTextOf(node), ctx.usedIds);
  return `<h${level} id="${esc(id)}">${ctx.inline(node.children)}</h${level}>`;
}
