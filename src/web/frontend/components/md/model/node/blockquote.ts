// 引用块（镜像 milkdown preset-commonmark node/blockquote）+ nx-kv 扩展：callout。
// 首行带 `[!TYPE] 标题` → 醒目色块（GFM/Obsidian 口径）；无标记 → 普通 blockquote。
// callout 纯文本正文保持旧观感（行 <br>、段 <br><br>）；检测到块级语法才走流式递归。
import type { Blockquote, BlockContent, Paragraph, PhrasingContent } from 'mdast';
import { esc, type RenderCtx } from '../types.js';

/** 剩余内容里是否含块级语法的起头（决定 callout 走流式递归还是纯文本拼接）。 */
const BLOCKY_RE = /^[ \t]*(?:[-*+]\s|\d+[.)]\s|```|\||#{1,6}\s|>)/m;

function textOf(children: PhrasingContent[]): string {
  return children
    .map((c) => {
      if (c.type === 'text' || c.type === 'inlineCode') return c.value;
      return 'children' in c ? textOf(c.children as PhrasingContent[]) : '';
    })
    .join('');
}

/** 首段去掉 `[!TYPE] 标题` 那一行后的剩余 phrasing（标题行吞到行尾换行为止）。 */
function stripTitleLine(children: PhrasingContent[]): PhrasingContent[] {
  const out: PhrasingContent[] = [];
  let first = true;
  for (const c of children) {
    if (first && c.type === 'text') {
      first = false;
      const v = c.value.replace(/^\[![A-Za-z][\w-]*\][ \t]*[^\n]*\n?/, '');
      if (v) out.push({ type: 'text', value: v });
      continue;
    }
    first = false;
    out.push(c);
  }
  return out;
}

export function renderBlockquote(node: Blockquote, ctx: RenderCtx): string {
  const first = node.children[0];
  if (first && first.type === 'paragraph') {
    const m = /^\[!([A-Za-z][\w-]*)\][ \t]*([^\n]*)/.exec(textOf(first.children));
    if (m) {
      const type = String(m[1] ?? '').toLowerCase();
      const title = String(m[2] ?? '').trim();
      const firstRest = stripTitleLine(first.children);
      const rest = node.children.slice(1);
      const restParas: PhrasingContent[][] = [];
      const restBlocky = rest.some((c) => {
        if (c.type !== 'paragraph') return true;
        if (BLOCKY_RE.test(textOf(c.children))) return true;
        restParas.push(c.children);
        return false;
      });
      const bodyHtml = restBlocky
        ? ctx.flow(
            [
              firstRest.length ? ({ type: 'paragraph', children: firstRest } as Paragraph) : null,
              ...rest,
            ].filter((c): c is BlockContent => c !== null),
          )
        : [firstRest, ...restParas]
            .filter((c) => c.length)
            .map((c) => ctx.inline(c))
            .join('<br><br>');
      return (
        `<div class="md-callout md-callout-${esc(type)}">` +
        (title ? `<div class="md-callout-t">${ctx.inline([{ type: 'text', value: title }])}</div>` : '') +
        `<div class="md-callout-b">${bodyHtml}</div></div>`
      );
    }
  }
  return `<blockquote>${ctx.flow(node.children as BlockContent[])}</blockquote>`;
}
