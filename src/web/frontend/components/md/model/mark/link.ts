// 链接渲染（镜像 milkdown preset-commonmark mark/link；nx-kv 口径按 href 形态分派）。
// 目标形态优先级：附件 fileId → nxkv 内部资源（task/ref/repo，#168 标题映射）→ http(s) 外链
// （新标签 + noopener，#142）→ 其余形态不产出链接，按字面文本显示（与旧渲染器一致：
// 非法目标当初就不该成链）。
import type { Link } from 'mdast';
import { looksLikeFileId } from '../../../../../../shared/attach.js';
import { esc, type RenderCtx } from '../types.js';

/** 外链锚点（#142）：`http(s)` 一律**新标签打开**，带 noopener。 */
export function externalAnchor(href: string, label: string): string {
  return `<a class="md-link" href="${href}" target="_blank" rel="noopener noreferrer" title="${href}">${label}</a>`;
}

/**
 * GFM autolink literal 只剥 ASCII 尾标点；旧渲染器口径里中文标点（，。；：！？等）
 * 也不算地址——裸 URL 紧跟中文标点时把尾巴留在链接外（仅限「显示文本=链接本身」的
 * 自动链接形态，显式 `[文本](url)` 不动）。
 */
const CN_TRAIL_RE = /[，。；：！？、）】\]]+$/;

/** ref 链接的显示名（#168）：优先**文档标题**（附件清单里服务端读盘补的正文首行 # 标题）。 */
function refTitleOf(target: string, text: string, ctx: RenderCtx): string {
  const m = String(target || '').match(/^nxkv:\/\/ref\/([^)\s]+)$/i);
  if (!m) return text;
  const t = ctx.refTitles.get(String(m[1] ?? ''));
  return t ? esc(t) : text;
}

export function renderLink(node: Link, ctx: RenderCtx): string {
  const href = String(node.url ?? '').trim();
  const label = ctx.inline(node.children, true);
  const text = node.children.map((c) => (c.type === 'text' ? c.value : '')).join('') || label;
  if (looksLikeFileId(href)) {
    return `<a class="md-att" href="/api/file/content/${href}" download="${esc(text)}" title="附件：${esc(text)}">${label}</a>`;
  }
  if (/^nxkv:\/\/(?:task|ref|repo)\//i.test(href)) {
    return `<a class="md-wl" data-nxkv="${esc(href)}" title="内部资源：${esc(href)}">${refTitleOf(href, label, ctx)}</a>`;
  }
  if (/^https?:\/\//.test(href)) {
    // 裸 URL 自动链接（显示文本=地址本身）：中文标点尾巴留在链接外
    const first = node.children.length === 1 ? node.children[0] : undefined;
    const only = first && first.type === 'text' ? first.value : null;
    if (only != null && only === href) {
      const trimmed = href.replace(CN_TRAIL_RE, '');
      if (trimmed !== href) {
        const tail = href.slice(trimmed.length);
        return externalAnchor(trimmed, trimmed) + esc(tail);
      }
    }
    return externalAnchor(esc(href), label);
  }
  // 其余目标（相对路径、mailto 等）：旧渲染器口径 = 保持字面文本，不产出链接
  return `[${label}](${esc(href)})`;
}
