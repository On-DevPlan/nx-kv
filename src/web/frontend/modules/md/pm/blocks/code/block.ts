// 代码块规格（镜像 BlockNote blocks/Code/block.ts：prop `language` + content
// "plain"（code:true 可编辑文本）+ CodeKeyboardShortcutsExtension 的键位语义）。
// 与 BlockNote 的差异：语言不落独立 attr——fence 行原文（fenceOpen/fenceClose）
// 逐字进 attrs，序列化拼回即逐字节（info string 里 `js {3}` 这类修饰原样保留）。
// bodyLines 钉住空正文行数（text 为空串时区分「无正文行」与「一个空行」）；
// 正文非空时以现文本为准（用户编辑优先于解析期计数）。未闭合 fence 归本规格。
import type { Node as PMNode, Schema } from 'prosemirror-model';
import { mdNode } from '../../schema.js';
import type { MdBlockSpec } from '../registry.js';

export function isCodeFenceBlock(block: string): boolean {
  return block.startsWith('```');
}

/** 拆 fence 块：{fenceOpen, body, bodyLines, fenceClose}（原始字节；未闭合 fenceClose=''）。 */
export function splitCodeFence(block: string): {
  fenceOpen: string;
  body: string;
  bodyLines: number;
  fenceClose: string;
} {
  const lines = block.split('\n');
  const fenceOpen = lines[0] ?? '';
  const last = lines[lines.length - 1] ?? '';
  const closed = lines.length >= 2 && last.startsWith('```');
  const bodyLines = closed ? lines.slice(1, -1) : lines.slice(1);
  return {
    fenceOpen,
    body: bodyLines.join('\n'),
    bodyLines: bodyLines.length,
    fenceClose: closed ? last : '',
  };
}

/** fence 行里的语言段（```js {3} → js），NodeView 语言下拉用。 */
export function fenceLanguage(fenceOpen: string): string {
  return fenceOpen.slice(3).trim().split(/\s+/)[0] ?? '';
}

/** 换语言只改 fence 行的语言段，保留其余 info string（BlockNote language prop 语义）。 */
export function withFenceLanguage(fenceOpen: string, lang: string): string {
  if (!lang) return fenceOpen;
  const rest = fenceOpen.slice(3).replace(/^\s*\S+/, '');
  return '```' + lang + rest;
}

export const codeSpec: MdBlockSpec = {
  type: 'codeBlock',
  match: isCodeFenceBlock,
  parse: (block, schema, id) => {
    const { fenceOpen, body, bodyLines, fenceClose } = splitCodeFence(block);
    return mdNode(schema, 'codeBlock').createChecked(
      { id, fenceOpen, fenceClose, bodyLines },
      body ? [schema.text(body)] : [],
    );
  },
  serialize: (node) => {
    const open = String(node.attrs.fenceOpen ?? '```');
    const close = String(node.attrs.fenceClose ?? '');
    const body = node.textContent;
    const n = body === '' ? Number(node.attrs.bodyLines ?? 0) : body.split('\n').length;
    const parts: string[] = [open];
    for (let i = 0; i < n; i++) parts.push(body.split('\n')[i] ?? '');
    if (close) parts.push(close);
    return parts.join('\n');
  },
};

export function codeBlockToPmNode(
  schema: Schema,
  id: string | null,
  fenceOpen: string,
  body = '',
  fenceClose = '',
): PMNode {
  const bodyLines = body === '' ? 0 : body.split('\n').length;
  return mdNode(schema, 'codeBlock').createChecked(
    { id, fenceOpen, fenceClose, bodyLines },
    body ? [schema.text(body)] : [],
  );
}
