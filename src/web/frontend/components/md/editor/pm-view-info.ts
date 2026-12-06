// PM 视图层的三块纯读函数：正文偏移换算、光标定位、选区信息。从 pm-editor.tsx
// 下沉（行数门禁）——调用面只有编辑器本体与 EditorApi，放 editor/ 与 sel-emit 同层。
import type { EditorView } from 'prosemirror-view';
import type { Node as PmNode } from 'prosemirror-model';
import type { SelectionInfo } from './types.js';
import { blockPlainText, pmDocToBlocks } from '../../../modules/md/pm/adapter.js';

/** 光标的正文块空间偏移（附件粘贴/拖放的 insertAt 口径）。 */
export function bodyOffsetOf(view: EditorView): number {
  const doc = view.state.doc;
  const pos = view.state.selection.head;
  const { blocks } = pmDocToBlocks(doc);
  const sep = '\n\n';
  let idx = 0;
  let result = blocks.join(sep).length;
  let done = false;
  doc.forEach((node, nodeOff) => {
    if (done) return;
    const plain = blockPlainText(node, nodeOff);
    if (pos >= nodeOff && pos < nodeOff + node.nodeSize) {
      let head = 0;
      for (let i = 0; i < idx; i++) head += (blocks[i] || '').length + sep.length;
      result = head + Math.min(plain.offsetOf(pos), (blocks[idx] || '').length);
      done = true;
    }
    idx += 1;
  });
  return result;
}

/** 正文块空间偏移 → PM pos（caretFromDiff 用；rawBlock 按 code 文本空间直算）。 */
export function posForOffset(doc: PmNode, offset: number): number {
  let acc = 0;
  let pos = 1;
  let found = offset <= 0;
  doc.forEach((block, blockOffset) => {
    if (found) return;
    if (block.type.name === 'rawBlock') {
      const len = block.content.size;
      if (acc + len >= offset) { pos = blockOffset + 1 + offset - acc; found = true; return; }
      acc += len;
      return;
    }
    block.forEach((inline, inlineOffset) => {
      if (found) return;
      const len = inline.type.name === 'hardBreak' ? 1 : inline.text?.length || 0;
      if (acc + len >= offset) { pos = inlineOffset + offset - acc; found = true; return; }
      acc += len;
    });
    if (!found) acc += 1;
  });
  return found ? pos : doc.content.size;
}

/** 选区 → 浮层定位信息（markdown 口径同 clipboardTextSerializer）。 */
export function selectionInfo(view: EditorView): SelectionInfo | null {
  const { from, to } = view.state.selection;
  if (from === to) return null;
  const text = view.state.doc.textBetween(from, to, '\n');
  if (!text.trim()) return null;
  const ids: string[] = [];
  const parts: string[] = [];
  view.state.doc.forEach((node, offset) => {
    if (offset + node.nodeSize <= from || offset >= to) return;
    ids.push(String(node.attrs?.id || '')); parts.push(node.textContent);
  });
  const end = view.coordsAtPos(to);
  const start = view.coordsAtPos(from);
  return {
    text, from, to, blockIds: ids, markdown: parts.join('\n\n'),
    x: (start.left + end.right) / 2,
    y: end.bottom + 8,
  };
}
