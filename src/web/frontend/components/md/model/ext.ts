// nx-kv 行内扩展层（milkdown 没有的语法）：==高亮== 与双链 [[目标|显示]]。
// 跑在**单个文本节点的值**上（walker 保证 code/link 内部不会进来），没有标签
// 保护问题——旧渲染器的 mapOutsideTags 标签扫描因此整个退役。
// 附件 fileId / nxkv:// 链接不走这里：它们在 mdast 里是真正的 link/image 节点，
// 由 mark/link.ts 与 node/image.ts 按 href 形态接管。
import { normalizeWikiTarget } from '../../../../../shared/wikilink.js';
import { esc, type RenderCtx } from './types.js';

/** 双链目标是否在索引里：完整路径（剥 .md）或文件名（末段）命中都算已解析。 */
export function wikiKnown(target: string, knownNames: Set<string> | null): boolean {
  if (!knownNames) return true;
  const norm = normalizeWikiTarget(target);
  if (!norm) return true;
  const leaf = norm.split('/').pop() ?? '';
  return knownNames.has(norm) || knownNames.has(leaf);
}

/** 文本节点的值 → HTML：转义、软换行 → <br>、==高亮==、双链（inLink 时跳过双链防嵌套 a）。 */
export function renderTextValue(value: string, ctx: RenderCtx, inLink = false): string {
  let html = esc(value).replace(/\n/g, '<br>');
  // ==高亮==：Obsidian 口径，非 CommonMark；math/code 已是独立节点，此处无保护需求
  html = html.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
  if (!inLink) {
    html = html.replace(/\[\[([^\[\]|]+)(?:\|([^\[\]]+))?\]\]/g, (_m, target: string, label?: string) => {
      const t = target.trim();
      const text = (label || target).trim();
      const miss = !wikiKnown(t, ctx.knownNames);
      return `<a class="md-wl${miss ? ' md-wl-miss' : ''}" data-wl="${esc(t)}" title="${miss ? '未解析：' : '双链：'}${esc(t)}">${esc(text)}</a>`;
    });
  }
  return html;
}
