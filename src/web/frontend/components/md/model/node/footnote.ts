// 脚注（GFM 口径：remark-gfm 产 footnoteDefinition / footnoteReference 节点）。
// 渲染形态沿用旧渲染器：正文上标引用 + 文末 ol.md-fn-list（↩ 返回正文）。
// 编号沿用旧口径 = **定义顺序**（不是首次引用顺序），渲染幂等。
import type { FootnoteDefinition, FootnoteReference, PhrasingContent } from 'mdast';
import { esc, type RenderCtx } from '../types.js';

/** 全树收集脚注定义（label → 编号，按定义顺序）；重复 label 首个胜出。 */
export function collectFootnoteDefs(
  root: { children: Array<{ type: string; label?: string; children?: unknown[] }> },
  nos: Map<string, number>,
): void {
  const walk = (nodes: Array<{ type: string; label?: string; children?: unknown[] }>): void => {
    for (const n of nodes) {
      if (n.type === 'footnoteDefinition' && n.label != null && !nos.has(n.label)) {
        nos.set(n.label, nos.size + 1);
      }
      if (Array.isArray(n.children)) walk(n.children as typeof nodes);
    }
  };
  walk(root.children);
}

export function renderFootnoteRef(node: FootnoteReference, ctx: RenderCtx): string {
  const label = String(node.label ?? node.identifier ?? '');
  const n = ctx.footnoteNos.get(label);
  if (!n) return esc(`[^${label}]`); // 未定义的 label 原样留着（旧口径）
  return `<sup class="md-fn-ref"><a href="#md-fn-${n}" id="md-fnref-${n}">${n}</a></sup>`;
}

/** 文末脚注列表（无脚注时返回空串）。 */
export function renderFootnoteList(defs: FootnoteDefinition[], ctx: RenderCtx): string {
  if (!defs.length) return '';
  const items = defs
    .map((def) => {
      const n = ctx.footnoteNos.get(String(def.label ?? ''));
      const body = def.children.map((c) => ctx.inline((c as { children: PhrasingContent[] }).children)).join('<br>');
      return `<li id="md-fn-${n}">${body}<a class="md-fn-back" href="#md-fnref-${n}" aria-label="返回正文">↩</a></li>`;
    })
    .join('');
  return `<ol class="md-fn-list">${items}</ol>`;
}
