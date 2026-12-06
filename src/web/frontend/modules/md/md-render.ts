// Markdown 渲染器（编排层）：remark 解析（parse.ts）→ mdast 分派渲染（render.ts）。
//
// 内核完全抄 milkdown 的选型：milkdown 自己不写解析规则，依赖 remark/micromark，
// 语法层只是逐节点渲染器（node/、mark/ 镜像其 preset-commonmark/preset-gfm 结构）。
// nx-kv 特有语法（fileId 附件、nxkv 链接、双链、callout、==高亮==、零依赖 LaTeX）
// 是渲染层扩展（ext.ts / node/），不进解析层。
//
// 本文件只负责「取数据 + 建 ctx + 调渲染 + 附件 chip 兜底」；标题目录抽取独立于
// 渲染管线（extractMdHeadings 手写行扫，成本远低于整棵 AST）。
import type { Attachment } from '../../components/md/attachments/attach-common.js';
import { parseMd } from '../../components/md/model/parse.js';
import { renderDoc, renderPhrasing, renderFlow, collectDefinitions } from '../../components/md/model/render.js';
import { esc, type RenderCtx } from '../../components/md/model/types.js';
import { collectFootnoteDefs, renderFootnoteList } from '../../components/md/model/node/footnote.js';
import type { FootnoteDefinition } from 'mdast';

/** 一个可跳转的标题（extractMdHeadings 的产出）。 */
export interface MdHeading {
  level: number;
  text: string;
  id: string;
}

export { headingAnchorId } from '../../components/md/model/heading-id.js';
import { headingAnchorId } from '../../components/md/model/heading-id.js';

/**
 * 从 markdown 抽 h1–h3（跳过 fenced code），供右侧滚动目录。
 *
 * 渲染支持 h1–h6（model/node/heading），但**目录只收 1–3**：长文里 4 级以下会淹没导航，
 * 这是目录的取舍，不是渲染能力的限制。
 */
export function extractMdHeadings(src: string | null | undefined): MdHeading[] {
  const out: MdHeading[] = [];
  const used = new Set<string>();
  let inCode = false;
  for (const line of String(src || '').split('\n')) {
    if (line.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = line.match(/^(#{1,3})\s+(.+)$/);
    if (!m) continue;
    const text = (m[2] ?? '').trim();
    out.push({ level: (m[1] ?? '').length, text, id: headingAnchorId(text, used) });
  }
  return out;
}

/**
 * @param src
 * @param attachments 附件清单（图片按名字内嵌、ref 条目提供标题映射）
 * @param knownNames 双链已解析名集合（normalizeWikiTarget 口径，含 path 与文件名）
 */
export function renderMarkdownHtml(
  src: string,
  attachments: Attachment[] = [],
  knownNames: Set<string> | null = null,
): string {
  const imgMap: Record<string, string> = {};
  // ref 标题映射（#168）：附件清单里 kind=ref 的条目 → refId → 文档标题。
  const refTitles = new Map<string, string>();
  for (const a of attachments) {
    if (!a) continue;
    if (a.type === 'image' && a.url) imgMap[a.name ?? ''] = a.url;
    if (a.kind === 'ref') {
      const id = String(a.refId || a.targetKey || a.targetRef || '');
      const title = String(a.docTitle || a.title || a.name || '');
      if (id && title) refTitles.set(id, title);
    }
  }

  const root = parseMd(src);
  const footnoteNos = new Map<string, number>();
  collectFootnoteDefs(root as unknown as { children: Array<{ type: string; label?: string; children?: unknown[] }> }, footnoteNos);
  const footnoteDefs = (root.children as unknown[]).filter(
    (c): c is FootnoteDefinition => (c as { type: string }).type === 'footnoteDefinition',
  );
  // definition 查表先建好（引用式链接 [text][label] 渲染时经 ctx 查）
  const definitions = collectDefinitions(root.children as unknown as Array<{ type: string; label?: string; url?: string; children?: unknown[] }>);

  const ctx: RenderCtx = {
    esc,
    knownNames,
    refTitles,
    imgMap,
    usedIds: new Set<string>(),
    footnoteNos,
    urlOfDefinition: (label) => definitions.get(label.trim().toLowerCase()) ?? '',
    inline: (children, inLink) => renderPhrasing(children, ctx, inLink),
    flow: (children) => renderFlow(children, ctx),
  };

  let html = renderDoc(root, ctx);

  // 文件附件 chip 只作兜底（#118 / #183）：正文未内联引用的真文件才挂。
  const isFileAttachment = (a: Attachment | null | undefined): boolean =>
    !!a && a.type !== 'image' && a.kind !== 'ref' && a.kind !== 'task' && a.kind !== 'url';
  const files = attachments.filter((a) => isFileAttachment(a) && !html.includes(String(a.id)));
  if (files.length) {
    html += files
      .map(
        (a) =>
          `<div class="mdw-attach-chip">${esc(a.name)}<span class="sz">${esc(a.size || '')}</span></div>`,
      )
      .join('');
  }
  // 脚注：文末列表（GFM 引用点上标在 node/footnote 渲染；无脚注时原样返回）
  html += renderFootnoteList(footnoteDefs, ctx);
  return html || '<p class="mdw-empty">（空文档）</p>';
}
