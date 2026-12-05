import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { Command } from 'prosemirror-state';
import { Plugin } from 'prosemirror-state';
import { chainCommands, setBlockType, splitBlock } from 'prosemirror-commands';
import type { EditorView } from 'prosemirror-view';
import type { Node as PmNode } from 'prosemirror-model';
import { mdNode, mdSchema } from '../../../modules/md/pm/schema.js';
import { newBlockId } from '../../../../../shared/blocks/index.js';
import { isInlineRawSyntax, takePendingRawFocus, takePendingRawSettle } from './raw-block-view.js';

export function blockById(doc: PmNode, id: string) {
  let hit: { node: PmNode; pos: number } | null = null;
  doc.forEach((node, pos) => { if (String(node.attrs?.id || '') === id) hit = { node, pos }; });
  return hit as { node: PmNode; pos: number } | null;
}

/** 右键菜单要开哪些入口：兜底块才有「编辑源码」，图片块另有「查看大图」。 */
export function blockMenuKind(doc: PmNode, id: string): 'plain' | 'raw' | 'image' {
  const node = blockById(doc, id)?.node;
  if (node?.type.name !== 'rawBlock') return 'plain';
  const syntax = String(node.attrs.syntax || '');
  if (isInlineRawSyntax(syntax)) return 'plain';
  return syntax === 'image' ? 'image' : 'raw';
}

export function insertBlockAfter(view: EditorView, id: string) {
  const hit = blockById(view.state.doc, id);
  if (!hit) return;
  const node = mdNode(mdSchema, 'paragraph').create({ id: newBlockId() });
  const tr = view.state.tr.insert(hit.pos + hit.node.nodeSize, node);
  tr.setSelection(TextSelection.near(tr.doc.resolve(hit.pos + hit.node.nodeSize + 1)));
  view.dispatch(tr);
  view.focus();
}

// rawBlock 是 atom-like 渲染（图片/表格/代码块），内部无法放光标。
// 选中它时按 Enter/方向键 → 在块后插入空段落并聚焦，让「图片下行」能继续输入。
export function exitRawBlockKey(key: string): Command {
  return (_state, dispatch, view) => !!dispatch && !!view && exitRawBlock(view, key);
}

/** 把光标放到 end 之后的可编辑位置：后面已是文本块就直接用，否则补一个空段落。 */
function caretAfterNode(view: EditorView, end: number): boolean {
  const { state } = view;
  const next = end < state.doc.content.size ? state.doc.nodeAt(end) : null;
  let tr = state.tr;
  if (!next || !next.isTextblock) tr = tr.insert(end, state.schema.nodes.paragraph!.create());
  tr = tr.setSelection(TextSelection.near(tr.doc.resolve(end + 1)));
  view.dispatch(tr);
  view.focus();
  return true;
}

/**
 * 光标贴边时删除相邻的兜底块：joinBackward/joinForward 对无 contentDOM 的原子块
 * （图片/代码块/表格）不生效，于是「图片后的空行按退格」什么都不发生——用户看到的
 * 就是「图片删不掉」。贴边判定按段落首/尾偏移，光标在行中间不接管。
 */
export function deleteAdjacentRawBlock(dir: 'back' | 'forward'): Command {
  return (state, dispatch) => {
    const sel = state.selection;
    if (!(sel instanceof TextSelection) || !sel.empty) return false;
    const { $from } = sel;
    const parent = $from.parent;
    if (parent.type.name !== 'paragraph' && parent.type.name !== 'heading') return false;
    const atEdge = dir === 'back' ? $from.parentOffset === 0 : $from.parentOffset === parent.content.size;
    if (!atEdge) return false;
    const start = $from.before();
    const doc = state.doc;
    const cur = doc.nodeAt(start);
    if (!cur) return false;
    const sibling = dir === 'back' ? doc.resolve(start).nodeBefore : doc.resolve(start + cur.nodeSize).nodeAfter;
    if (!sibling || sibling.type.name !== 'rawBlock' || isInlineRawSyntax(sibling.attrs.syntax)) return false;
    if (!dispatch) return true;
    const from = dir === 'back' ? start - sibling.nodeSize : start + cur.nodeSize;
    let tr = state.tr.delete(from, from + sibling.nodeSize);
    const caret = Math.max(1, Math.min(tr.mapping.map(sel.from), tr.doc.content.size - 1));
    tr = tr.setSelection(TextSelection.near(tr.doc.resolve(caret)));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** 找出 pos 处（或紧邻 pos 之前）的非行内兜底块——它的文本不可编辑，光标不能留在里面。 */
function deadRawBlockAt(doc: PmNode, pos: number): { start: number; node: PmNode } | null {
  let hit: { start: number; node: PmNode } | null = null;
  doc.forEach((node, off) => {
    if (pos > off && pos < off + node.nodeSize) hit = { start: off, node };
  });
  if (hit) {
    const h = hit as { start: number; node: PmNode };
    return h.node.type.name === 'rawBlock' && !isInlineRawSyntax(h.node.attrs.syntax) ? h : null;
  }
  // 边界：pos 处若是文本块，说明正好落在可编辑位置，不该劫持
  const after = doc.nodeAt(pos);
  if (after) {
    if (after.type.name !== 'rawBlock' || isInlineRawSyntax(after.attrs.syntax)) return null;
    return { start: pos, node: after };
  }
  const before = doc.resolve(pos).nodeBefore;
  if (before && before.type.name === 'rawBlock' && !isInlineRawSyntax(before.attrs.syntax)) {
    return { start: pos - before.nodeSize, node: before };
  }
  return null;
}

/**
 * 点击图片/代码块/表格：这些块内没有可编辑位置，PM 默认会把光标丢进它的文本里，
 * 于是紧接着的键入被 ignoreMutation 吞掉（"图片下方输入不了字"）。
 * 点图片本身 → 选中整块（退格/Delete 可删、拖动可移）；点块内其它空白 →
 * 改写为「块后新建/复用段落并聚焦」，点哪儿都能继续打字。
 */
export function redirectRawBlockClick(view: EditorView, pos: number, event?: MouseEvent): boolean {
  const hit = deadRawBlockAt(view.state.doc, pos);
  if (!hit) return false;
  const target = event?.target;
  const el = target instanceof Element ? target : null;
  // 编辑器内灯箱已让位（见 lightbox.ts），图片点击在这里变成块选中而不是预览放大
  if (view.editable && el?.closest('.mdw-pm-raw-render img')) {
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, hit.start)));
    view.focus();
    return true;
  }
  return caretAfterNode(view, hit.start + hit.node.nodeSize);
}

function exitRawBlock(view: EditorView, key: string): boolean {
  const { selection, doc } = view.state;
  let start = -1;
  if (selection instanceof NodeSelection && selection.node.type.name === 'rawBlock') {
    start = selection.from;
  } else {
    // 光标已经落进兜底块文本里（点击/粘贴/程序移动都可能）：同样按"块外"处理
    const $from = selection.$from;
    for (let d = $from.depth; d > 0; d--) {
      const n = $from.node(d);
      if (n.type.name === 'rawBlock' && !isInlineRawSyntax(n.attrs.syntax)) { start = $from.before(d); break; }
    }
  }
  if (start < 0) return false;
  const node = doc.nodeAt(start);
  if (!node) return false;
  const end = start + node.nodeSize;
  if (key === 'Enter') return caretAfterNode(view, end);
  const dir = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
  const tr = view.state.tr.setSelection(TextSelection.near(doc.resolve(dir > 0 ? end : start), dir));
  view.dispatch(tr);
  view.focus();
  return true;
}

/**
 * rawBlock 的收尾插件，必须挂在 PM 之后（这里是 updateStateInner 末尾）：
 * 1) 聚焦收口——NodeView 构造器/事件里 focus() 会被 PM 的焦点恢复覆盖；
 * 2) 点击兜底块改写落点——避免光标卡在不可编辑区域。
 */
export function rawBlockSettlePlugin(): Plugin {
  return new Plugin({
    view: () => ({ update: () => { const el = takePendingRawFocus(); if (el) el.focus(); else takePendingRawSettle()?.(); } }),
    props: { handleClick: (view, pos, event) => redirectRawBlockClick(view, pos, event) },
  });
}

/**
 * 块级按键：Enter/方向键把光标送出原子块（块内没有可编辑位置），退格/Delete 删掉
 * 贴边的原子块（joinBackward 对无 contentDOM 的块无效）。
 */
export function rawBlockKeymap(): Record<string, Command> {
  return {
    Enter: chainCommands(exitRawBlockKey('Enter'), splitBlock, setBlockType(mdNode(mdSchema, 'paragraph'))),
    ArrowDown: exitRawBlockKey('ArrowDown'),
    ArrowUp: exitRawBlockKey('ArrowUp'),
    Backspace: deleteAdjacentRawBlock('back'),
    Delete: deleteAdjacentRawBlock('forward'),
  };
}

export function runBlockOp(view: EditorView | null, id: string, op: string) {
  if (!view) return;
  const hit = blockById(view.state.doc, id);
  if (!hit) return;
  const { node, pos } = hit;
  if (op === 'delete') {
    if (view.state.doc.childCount <= 1) {
      view.dispatch(view.state.tr.replaceWith(pos, pos + node.nodeSize, mdNode(mdSchema, 'paragraph').create({ id: newBlockId() })));
    } else view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
  } else if (op === 'duplicate') {
    const copy = node.type.create({ ...node.attrs, id: newBlockId() }, node.content, node.marks);
    view.dispatch(view.state.tr.insert(pos + node.nodeSize, copy));
  } else if (op === 'up' || op === 'down') {
    const delta = op === 'up' ? -1 : 1;
    const targetPos = pos + delta * node.nodeSize;
    if (targetPos < 0 || targetPos + node.nodeSize > view.state.doc.content.size) return;
    const target = view.state.doc.nodeAt(targetPos);
    if (!target) return;
    const tr = view.state.tr.delete(pos, pos + node.nodeSize);
    tr.insert(delta < 0 ? targetPos : targetPos - node.nodeSize, node);
    view.dispatch(tr);
  }
}
