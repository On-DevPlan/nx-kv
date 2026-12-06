// mdast → HTML 分派核心（镜像 @milkdown/transformer 的桥职责）：
// flow 分派块级节点、phrasing 分派行内节点，逐节点渲染器住在 node/ 与 mark/。
// 未知节点兜底：块级递归渲染子树、行内拍平文本——上游新增节点类型时不至于丢内容。
import type { BlockContent, PhrasingContent, Root, RootContent, LinkReference, ImageReference } from 'mdast';
import { esc, type RenderCtx } from './types.js';
import { renderTextValue } from './ext.js';
import { renderEmphasis, renderStrong, renderDelete } from './mark/emphasis.js';
import { renderInlineCode } from './mark/inline-code.js';
import { renderLink } from './mark/link.js';
import { renderBreak } from './mark/break.js';
import { renderParagraph } from './node/paragraph.js';
import { renderHeading } from './node/heading.js';
import { renderBlockquote } from './node/blockquote.js';
import { renderCodeBlock } from './node/code-block.js';
import { renderThematicBreak } from './node/hr.js';
import { renderHtml } from './node/html.js';
import { renderImage } from './node/image.js';
import { renderList } from './node/list.js';
import { renderTable } from './node/table.js';
import { renderMathBlock, renderInlineMath } from './node/math.js';
import { renderFootnoteRef } from './node/footnote.js';


type AnyNode = BlockContent | PhrasingContent | RootContent | { type: string; [k: string]: unknown };

/** 行内节点分派；inLink = 已在 <a> 内（不产嵌套链接，双链也停）。 */
function phrasing(node: AnyNode, ctx: RenderCtx, inLink: boolean): string {
  switch (node.type) {
    case 'text': return renderTextValue(String((node as { value: string }).value), ctx, inLink);
    case 'emphasis': return renderEmphasis(node as never, ctx);
    case 'strong': return renderStrong(node as never, ctx);
    case 'delete': return renderDelete(node as never, ctx);
    case 'inlineCode': return renderInlineCode(node as never, ctx);
    case 'link': return renderLink(node as never, ctx);
    case 'image': return renderImage(node as never, ctx);
    case 'break': return renderBreak(node as never);
    case 'inlineMath': return renderInlineMath(node as never);
    case 'footnoteReference': return renderFootnoteRef(node as never, ctx);
    case 'linkReference': {
      const url = ctx.urlOfDefinition(String((node as LinkReference).label ?? (node as LinkReference).identifier ?? ''));
      if (!url) return `[${ctx.inline((node as LinkReference).children, true)}][${esc(String((node as LinkReference).label ?? ''))}]`;
      return renderLink({ ...(node as LinkReference), url } as never, ctx);
    }
    case 'imageReference': {
      const ref = node as ImageReference;
      const url = ctx.urlOfDefinition(String(ref.label ?? ref.identifier ?? ''));
      if (!url) return `![${esc(String(ref.alt ?? ref.label ?? ''))}]`;
      return renderImage({ type: 'image', url, alt: String(ref.alt ?? ref.label ?? ''), title: null } as never, ctx);
    }
    case 'html': return renderTextValue(String((node as { value: string }).value), ctx, inLink);
    default: {
      // 未知行内节点：拍平子内容，值节点当文本
      const n = node as { value?: string; children?: PhrasingContent[] };
      if (n.children) return ctx.inline(n.children, inLink);
      return n.value != null ? renderTextValue(n.value, ctx, inLink) : '';
    }
  }
}

/** 块级节点分派。 */
function flowNode(node: AnyNode, ctx: RenderCtx): string {
  switch (node.type) {
    case 'paragraph': return renderParagraph(node as never, ctx);
    case 'heading': return renderHeading(node as never, ctx);
    case 'blockquote': return renderBlockquote(node as never, ctx);
    case 'code': return renderCodeBlock(node as never, ctx);
    case 'thematicBreak': return renderThematicBreak(node as never);
    case 'html': return renderHtml(node as never, ctx);
    case 'list': return renderList(node as never, ctx);
    case 'table': return renderTable(node as never, ctx);
    case 'math': return renderMathBlock(node as never);
    default: {
      // definition 不直接渲染（查表用）；未知块级节点递归子树兜底
      const n = node as { children?: Array<BlockContent | RootContent> };
      if (n.children) return ctx.flow(n.children as BlockContent[]);
      return '';
    }
  }
}

/** 行内内容渲染入口（挂到 ctx.inline）。 */
export function renderPhrasing(children: PhrasingContent[], ctx: RenderCtx, inLink = false): string {
  return children.map((c) => phrasing(c as AnyNode, ctx, inLink)).join('');
}

/** 块级内容渲染入口（挂到 ctx.flow）。 */
export function renderFlow(children: Array<BlockContent | RootContent>, ctx: RenderCtx): string {
  return children.filter((c) => c.type !== 'definition').map((c) => flowNode(c as AnyNode, ctx)).join('');
}

/** definition 查表（remark 不做解析还原，mdast 只存 definition 节点）。label 小写 → url。 */
type WalkNode = { type: string; children?: unknown[]; label?: string; url?: string };

export function collectDefinitions(children: WalkNode[]): Map<string, string> {
  const map = new Map<string, string>();
  const walk = (nodes: WalkNode[]): void => {
    for (const n of nodes) {
      if (n.type === 'definition' && n.label != null && n.url != null && !map.has(n.label.toLowerCase())) {
        map.set(n.label.toLowerCase(), n.url);
      }
      if (Array.isArray(n.children)) walk(n.children as WalkNode[]);
    }
  };
  walk(children);
  return map;
}

export function renderDoc(root: Root, ctx: RenderCtx): string {
  return renderFlow(root.children, ctx);
}
