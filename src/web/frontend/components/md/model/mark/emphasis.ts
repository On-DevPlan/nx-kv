// 强调类行内渲染（镜像 milkdown preset-commonmark mark/emphasis：em / strong / del）。
// 标签沿用旧渲染器口径 <em> / <b> / <del>——CSS 与测试钉子依赖这些约定。
import type { Emphasis, Delete, Strong } from 'mdast';
import type { RenderCtx } from '../types.js';

export function renderEmphasis(node: Emphasis, ctx: RenderCtx): string {
  return `<em>${ctx.inline(node.children)}</em>`;
}

export function renderStrong(node: Strong, ctx: RenderCtx): string {
  return `<b>${ctx.inline(node.children)}</b>`;
}

/** GFM 删除线（remark-gfm 产 delete 节点）。 */
export function renderDelete(node: Delete, ctx: RenderCtx): string {
  return `<del>${ctx.inline(node.children)}</del>`;
}
