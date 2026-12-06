// 图片（镜像 milkdown preset-commonmark node/image；nx-kv 口径按目标形态分派）。
// fileId → 面板内容端点直出；附件清单 name→url 映射兜底（v1 老数据）；
// 都不命中 → 按字面 `![alt](url)` 显示（旧渲染器口径：非法目标不成图）。
// mdast 里 image 恒为 phrasing（段落内节点），段落壳由 paragraph 渲染器负责。
import type { Image } from 'mdast';
import { looksLikeFileId } from '../../../../../../shared/attach.js';
import { esc, type RenderCtx } from '../types.js';

/** 非安全协议的 url 不放行（data/blob/http(s)/# 同源锚点之外一概字面）。 */
function safeUrl(raw: string): string {
  return /^(data:|blob:|https?:|#)/.test(raw) ? raw : '';
}

export function renderImage(node: Image, ctx: RenderCtx): string {
  const alt = String(node.alt ?? '');
  const target = String(node.url ?? '').trim();
  if (looksLikeFileId(target)) {
    return `<img class="md-att-img" src="/api/file/content/${target}" alt="${esc(alt)}">`;
  }
  const mapped = safeUrl(ctx.imgMap[target] || '');
  if (mapped) return `<img src="${mapped}" alt="${esc(alt)}">`;
  return `![${esc(alt)}](${esc(target)})`;
}
