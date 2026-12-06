// 数学块规格（镜像 BlockNote math-block 的 mathBlock：content "plain" +
// preview 渲染）。与阅读态 mathBlockSyntax 同口径但只收**形态完整**的块：
//   - 多行：`$$` 独占行开、`$$` 独占行收（首行同行起头 `$$ x` 不收——留 rawBlock）
//   - 单行：`$$…$$` 整行闭合且非 `$$$$`
// 字节保真：open（首行原文）/ body（中间行原文）/ close（收行原文）/ bodyLines
// （空正文行数，语义同 codeSpec）。
import type { Node as PMNode, Schema } from 'prosemirror-model';
import { mdNode } from '../../schema.js';
import type { MdBlockSpec } from '../registry.js';

const DOLLARS_RE = /^\$\$/;

export interface MathParts {
  open: string;
  body: string;
  bodyLines: number;
  close: string;
}

export function splitMathBlock(block: string): MathParts | null {
  const lines = block.split('\n');
  const open = lines[0] ?? '';
  if (!DOLLARS_RE.test(open)) return null;
  if (lines.length === 1) {
    // 单行 $$…$$：整行闭合且非 $$$$（对齐 mathBlockSyntax 的单行分支）
    const t = open;
    if (t.length > 4 && t.endsWith('$$') && !t.startsWith('$$$$')) {
      return { open: t, body: '', bodyLines: 0, close: '' };
    }
    return null;
  }
  const last = lines[lines.length - 1] ?? '';
  if (last.trim() !== '$$') return null; // 只认 `$$` 独占行收（畸形留 rawBlock）
  const bodyLines = lines.slice(1, -1);
  return { open, body: bodyLines.join('\n'), bodyLines: bodyLines.length, close: last };
}

/** NodeView 预览用的表达式：单行剥壳，多行取正文。 */
export function mathExprOf(node: PMNode): string {
  const open = String(node.attrs.open ?? '');
  if (node.attrs.close) return node.textContent;
  const t = open.trim();
  return t.length > 4 && t.endsWith('$$') ? t.slice(2, -2).trim() : node.textContent;
}

export const mathSpec: MdBlockSpec = {
  type: 'mathBlock',
  match: (block) => splitMathBlock(block) !== null,
  parse: (block, schema, id) => {
    const parts = splitMathBlock(block)!;
    return mdNode(schema, 'mathBlock').createChecked(
      { id, open: parts.open, close: parts.close, bodyLines: parts.bodyLines },
      parts.body ? [schema.text(parts.body)] : [],
    );
  },
  serialize: (node) => {
    const open = String(node.attrs.open ?? '$$');
    const close = String(node.attrs.close ?? '');
    const body = node.textContent;
    if (!close) return open; // 单行形态：表达式在 open 里
    const n = body === '' ? Number(node.attrs.bodyLines ?? 0) : body.split('\n').length;
    const parts: string[] = [open];
    for (let i = 0; i < n; i++) parts.push(body.split('\n')[i] ?? '');
    parts.push(close);
    return parts.join('\n');
  },
};

export function mathBlockToPmNode(schema: Schema, id: string | null, open = '$$', body = '', close = '$$'): PMNode {
  const bodyLines = body === '' ? 0 : body.split('\n').length;
  return mdNode(schema, 'mathBlock').createChecked(
    { id, open, close, bodyLines },
    body ? [schema.text(body)] : [],
  );
}
