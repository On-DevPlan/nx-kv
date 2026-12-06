// GFM 表格（镜像 milkdown preset-gfm node/table；remark-gfm 产 table/tableRow/tableCell）。
// 对齐与表头口径沿用旧渲染器：md-table 类 + th/td 的 text-align style。
import type { Table, TableRow, TableCell } from 'mdast';
import type { RenderCtx } from '../types.js';

function alignAttr(align: string | null): string {
  return align ? ` style="text-align:${align}"` : '';
}

function renderRow(cells: TableCell[], tag: 'th' | 'td', aligns: Array<string | null>, ctx: RenderCtx): string {
  return (
    '<tr>' +
    cells
      .map((c, k) => `<${tag}${alignAttr(aligns[k] ?? '')}>${ctx.inline(c.children)}</${tag}>`)
      .join('') +
    '</tr>'
  );
}

export function renderTable(node: Table, ctx: RenderCtx): string {
  const aligns = node.align ?? [];
  const head = node.children[0];
  let html = '<table class="md-table"><thead>';
  if (head) html += renderRow((head as TableRow).children, 'th', aligns, ctx);
  html += '</thead>';
  const body = node.children.slice(1);
  if (body.length) {
    html += `<tbody>${body.map((r) => renderRow((r as TableRow).children, 'td', aligns, ctx)).join('')}</tbody>`;
  }
  return `${html}</table>`;
}
