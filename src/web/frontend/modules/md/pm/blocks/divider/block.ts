// 分隔线规格（镜像 BlockNote blocks/Divider/block.ts：hr 叶子节点，无内容，
// `---` 输入规则转块）。字节保真：markup 存整行原文（`---`/`***`/`___` 及 3+ 变体）。
// 多行块不归本规格（rawBlock 兜底保字节）。
import type { Node as PMNode, Schema } from 'prosemirror-model';
import { mdNode } from '../../schema.js';
import type { MdBlockSpec } from '../registry.js';

const MARKUP_RE = /^(?:-{3,}|\*{3,}|_{3,})$/;

export function isDividerLine(block: string): boolean {
  return MARKUP_RE.test(block);
}

/** divider / image 等叶子原子块的公共形态：单行块才算。 */
export function isSingleLine(block: string): boolean {
  return !block.includes('\n');
}

export const dividerSpec: MdBlockSpec = {
  type: 'divider',
  match: (block) => isSingleLine(block) && MARKUP_RE.test(block),
  parse: (block, schema, id) => mdNode(schema, 'divider').createChecked({ id, markup: block }),
  serialize: (node) => String(node.attrs.markup ?? '---'),
};

export function dividerToPmNode(schema: Schema, id: string | null, markup: string): PMNode {
  return mdNode(schema, 'divider').createChecked({ id, markup });
}
