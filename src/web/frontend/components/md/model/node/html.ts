// raw HTML 节点（镜像 milkdown preset-commonmark node/html）。
// 安全口径与旧渲染器一致：一律**转义后字面显示**，不放宽为透传。
import type { Html } from 'mdast';
import { esc, type RenderCtx } from '../types.js';

export function renderHtml(node: Html, _ctx: RenderCtx): string {
  return esc(node.value).replace(/\n/g, '<br>');
}
