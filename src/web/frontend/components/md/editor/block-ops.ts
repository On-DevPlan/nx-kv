import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { Command } from 'prosemirror-state';
import { Plugin } from 'prosemirror-state';
import {
  chainCommands, joinTextblockBackward, joinTextblockForward, setBlockType, splitBlock,
} from 'prosemirror-commands';
import { liftListItem, sinkListItem, splitListItem } from 'prosemirror-schema-list';
import type { EditorView } from 'prosemirror-view';
import type { Node as PmNode } from 'prosemirror-model';
import { mdNode, mdSchema } from '../../../modules/md/pm/schema.js';
import { newBlockId } from '../../../../../shared/blocks/index.js';
import { takePendingRawFocus } from './raw-block-view.js';
import { codeBlockToPmNode } from '../../../modules/md/pm/blocks/code/block.js';

/** M3 起的叶子原子块（BlockNote content:"none" 同款）：内部无光标语义，按死区处理。 */
function isAtomBlockName(name: string): boolean {
  return name === 'rawBlock' || name === 'divider' || name === 'image';
}

export function blockById(doc: PmNode, id: string) {
  let hit: { node: PmNode; pos: number } | null = null;
  doc.forEach((node, pos) => { if (String(node.attrs?.id || '') === id) hit = { node, pos }; });
  return hit as { node: PmNode; pos: number } | null;
}

/** 右键菜单要开哪些入口：兜底块才有「编辑源码」，图片块另有「查看大图」。
 *  M2 起列表/引用是真节点，天然落 'plain'。 */
export function blockMenuKind(doc: PmNode, id: string): 'plain' | 'raw' | 'image' {
  const node = blockById(doc, id)?.node;
  if (node?.type.name !== 'rawBlock') return 'plain';
  return String(node.attrs.syntax || '') === 'image' ? 'image' : 'raw';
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
 * M2 起列表/引用是真节点，贴边退格交给原生 joinBackward，这里不再过问。
 */
export function deleteAdjacentRawBlock(dir: 'back' | 'forward'): Command {
  return (state, dispatch) => {
    const sel = state.selection;
    if (!(sel instanceof TextSelection) || !sel.empty) return false;
    const { $from } = sel;
    const parent = $from.parent;
    if (parent.type.name !== 'paragraph' && parent.type.name !== 'heading') return false;
    if ($from.depth !== 1) return false; // 列表项/引用行内的段落不接管（原生命令处理）
    const atEdge = dir === 'back' ? $from.parentOffset === 0 : $from.parentOffset === parent.content.size;
    if (!atEdge) return false;
    const start = $from.before();
    const doc = state.doc;
    const cur = doc.nodeAt(start);
    if (!cur) return false;
    const sibling = dir === 'back' ? doc.resolve(start).nodeBefore : doc.resolve(start + cur.nodeSize).nodeAfter;
    if (!sibling || !isAtomBlockName(sibling.type.name)) return false;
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
    return isAtomBlockName(h.node.type.name) ? h : null;
  }
  // 边界：pos 处若是文本块，说明正好落在可编辑位置，不该劫持
  const after = doc.nodeAt(pos);
  if (after) {
    if (!isAtomBlockName(after.type.name)) return null;
    return { start: pos, node: after };
  }
  const before = doc.resolve(pos).nodeBefore;
  if (before && isAtomBlockName(before.type.name)) {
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
  if (view.editable && el?.closest('.mdw-pm-raw-render img, .mdw-pm-image img')) {
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, hit.start)));
    view.focus();
    return true;
  }
  return caretAfterNode(view, hit.start + hit.node.nodeSize);
}

function exitRawBlock(view: EditorView, key: string): boolean {
  const { selection, doc } = view.state;
  let start = -1;
  if (selection instanceof NodeSelection && isAtomBlockName(selection.node.type.name)) {
    start = selection.from;
  } else {
    // 光标已经落进兜底块文本里（点击/粘贴/程序移动都可能）：同样按"块外"处理
    const $from = selection.$from;
    for (let d = $from.depth; d > 0; d--) {
      const n = $from.node(d);
      if (isAtomBlockName(n.type.name)) { start = $from.before(d); break; }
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
 * 引用行的回车语义（BlockNote/Typora 口径）：
 * - 非空行 → 返回 false 落给 splitBlock（拆行保持引用，attrs 随 split 复制；
 *   此前「末行任意光标位→出块」会把行中 Enter 也拦截，引用块永远拆不出第二行）
 * - 空行：整块就这一行 → 整块换空段落（delete 会因「blockquote 不能为空」被吃掉）；
 *   还有多行时删行——中间行光标吸到下一行行首，末行删完出块到引用块后
 */
export const quoteLineEnter: Command = (state, dispatch, view) => {
  const { $from } = state.selection;
  if ($from.parent.type.name !== 'quoteLine' || $from.depth < 2) return false;
  const bq = $from.node($from.depth - 1);
  if (bq.type.name !== 'blockquote') return false;
  if ($from.parent.content.size > 0) return false;
  if (!dispatch || !view) return true;
  const bqStart = $from.before($from.depth - 1);
  if (bq.childCount <= 1) {
    const tr = state.tr.replaceWith(bqStart, bqStart + bq.nodeSize, mdNode(mdSchema, 'paragraph').create());
    tr.setSelection(TextSelection.near(tr.doc.resolve(bqStart + 1)));
    dispatch(tr.scrollIntoView());
    view.focus();
    return true;
  }
  const isLast = $from.index($from.depth - 1) === bq.childCount - 1;
  const tr = state.tr.delete($from.before(), $from.after());
  if (isLast) {
    const end = tr.mapping.map(bqStart + bq.nodeSize, -1);
    dispatch(tr.scrollIntoView());
    return caretAfterNode(view, Math.max(1, end));
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve($from.before()), 1));
  dispatch(tr.scrollIntoView());
  view.focus();
  return true;
};

/**
 * 代码/数学块键盘（镜像 BlockNote CodeKeyboardShortcutsExtension）：
 * - Delete 在空块内 → 删整块
 * - Tab 在代码块内 → 插两个空格
 * - Enter 在代码块末尾且已有连续两换行 → 出块（把 

 留给……BlockNote 是删掉出块，
 *   nx-kv 同口径：删两换行、光标去块后段落）；数学块末尾 Enter 直接出块
 * - 其余 Enter 在 code:true 文本块里 = 插入换行（codeBlock 不能被 splitBlock 拆成两块）
 */
/** joinTextblock 的代码块守卫：code:true 块不参与跨 textblock 合并（会把段落吸进代码块）。 */
function joinTextblockUnlessCode(_dir: 'back' | 'forward'): Command {
  return (state, dispatch, view) => {
    const parent = state.selection.$from.parent;
    if (parent.type.name === 'codeBlock' || parent.type.name === 'mathBlock') return false;
    return _dir === 'back' ? joinTextblockBackward(state, dispatch, view) : joinTextblockForward(state, dispatch, view);
  };
}

export const codeMathKeyCmds = {
  deleteEmpty: ((state, dispatch, view) => {
    const { $from, empty } = state.selection;
    if (!empty) return false;
    const parent = $from.parent;
    if (parent.type.name !== 'codeBlock' && parent.type.name !== 'mathBlock') return false;
    if (parent.content.size !== 0) return false;
    if (!dispatch || !view) return true;
    const top = $from.before(1);
    const node = state.doc.nodeAt(top);
    if (!node) return false;
    const tr = state.tr.delete(top, top + node.nodeSize);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(1, Math.min(top, tr.doc.content.size - 1)))));
    dispatch(tr.scrollIntoView());
    view.focus();
    return true;
  }) as Command,
  codeTab: ((state, dispatch, view) => {
    const { $from } = state.selection;
    if ($from.parent.type.name !== 'codeBlock' || !$from.parent.type.spec.code) return false;
    if (!dispatch) return true;
    dispatch(state.tr.insertText('  ').scrollIntoView());
    view?.focus();
    return true;
  }) as Command,
  codeMathEnter: ((state, dispatch, view) => {
    const { $from } = state.selection;
    const parent = $from.parent;
    if (parent.type.name !== 'codeBlock' && parent.type.name !== 'mathBlock') return false;
    if (!dispatch || !view) return true;
    const atEnd = $from.parentOffset === parent.content.size;
    if (!atEnd) {
      dispatch(state.tr.insertText('\n').scrollIntoView());
      view.focus();
      return true;
    }
    const top = $from.before(1);
    const topNode = state.doc.nodeAt(top);
    if (!topNode) return false;
    // 代码块按 BlockNote 口径：末尾且以 \n\n 收尾才出块（删掉双换行）；行中/单换行 = 插 \n
    if (parent.type.name === 'codeBlock' && !parent.textContent.endsWith('\n\n')) {
      dispatch(state.tr.insertText('\n').scrollIntoView());
      view.focus();
      return true;
    }
    const tr = state.tr;
    if (parent.type.name === 'codeBlock') tr.delete($from.pos - 2, $from.pos);
    if (!tr.docChanged) return caretAfterNode(view, top + topNode.nodeSize);
    const end = tr.mapping.map(top + topNode.nodeSize, -1);
    dispatch(tr.scrollIntoView());
    return caretAfterNode(view, Math.max(1, end));
  }) as Command,
  modAltC: ((state, dispatch, view) => {
    const { $from } = state.selection;
    if ($from.parent.type.name !== 'paragraph' || $from.depth !== 1) return false;
    if (!dispatch || !view) return true;
    const text = $from.parent.textContent;
    const node = codeBlockToPmNode(view.state.schema, $from.parent.attrs.id || '', '```', text);
    const tr = state.tr.replaceWith($from.before(), $from.after(), node);
    tr.setSelection(TextSelection.near(tr.doc.resolve($from.before() + 1)));
    dispatch(tr.scrollIntoView());
    view.focus();
    return true;
  }) as Command,
};

/** Mod-Enter：从最外层列表/引用块整体退出，光标落到块后的段落（Notion 口径）。 */
export const exitListKey: Command = (_state, dispatch, view) => {
  if (!dispatch || !view) return false;
  const { $from } = view.state.selection;
  // 升序找第一个（最外层）结构块命中，整块送出
  for (let d = 1; d <= $from.depth; d++) {
    const node = $from.node(d);
    const name = node.type.name;
    if (name === 'bulletList' || name === 'orderedList' || name === 'blockquote') {
      return caretAfterNode(view, $from.before(d) + node.nodeSize);
    }
  }
  return false;
};

/**
 * 空列表项的 Enter：lift 出列表变段落（prosemirror-schema-list 顶层空项不给出口——
 * 它的 splitListItem 空分支只处理嵌套列表；这里补齐 BlockNote/Notion 的空项 Enter 出块）。
 */
export const exitEmptyListItem: Command = (state, dispatch, view) => {
  const { $from, empty } = state.selection;
  if (!empty) return false;
  if ($from.parent.type.name !== 'paragraph' || $from.parent.content.size !== 0) return false;
  let inList = false;
  for (let d = $from.depth - 1; d >= 1; d--) {
    if ($from.node(d).type.name === 'listItem') { inList = true; break; }
  }
  if (!inList) return false;
  return liftListItem(mdNode(mdSchema, 'listItem'))(state, dispatch, view);
};

/**
 * 块级按键：
 * - Enter：原子兜底块送出 → 引用行出块 → 空列表项出列表 → splitListItem（列表续项）→ splitBlock 兜底
 * - Tab/Shift-Tab：列表缩进/升格（列表外不接管，浏览器焦点行为不变）
 * - Mod-Enter：出列表/引用块
 * - ArrowDown/Up：把光标送出原子兜底块（块内没有可编辑位置）
 * - Backspace/Delete：删贴边的原子兜底块 + joinTextblock（列表项/引用行边缘的拼接——
 *   baseKeymap 的 joinBackward/Forward 越不过 listItem 屏障，example-setup 就是补这两个命令）
 */
export function rawBlockKeymap(): Record<string, Command> {
  const item = mdNode(mdSchema, 'listItem');
  return {
    Enter: chainCommands(exitRawBlockKey('Enter'), quoteLineEnter, exitEmptyListItem, splitListItem(item), codeMathKeyCmds.codeMathEnter, splitBlock, setBlockType(mdNode(mdSchema, 'paragraph'))),
    Tab: chainCommands(sinkListItem(item), codeMathKeyCmds.codeTab),
    'Shift-Tab': liftListItem(item),
    'Mod-Enter': exitListKey,
    ArrowDown: exitRawBlockKey('ArrowDown'),
    ArrowUp: exitRawBlockKey('ArrowUp'),
    Backspace: chainCommands(deleteAdjacentRawBlock('back'), joinTextblockUnlessCode('back'), joinTextblockBackward),
    Delete: chainCommands(deleteAdjacentRawBlock('forward'), codeMathKeyCmds.deleteEmpty, joinTextblockUnlessCode('forward'), joinTextblockForward),
    'Mod-Alt-c': codeMathKeyCmds.modAltC,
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

/**
 * rawBlock 的收尾插件，必须挂在 PM 之后（这里是 updateStateInner 末尾）：
 * 1) 聚焦收口——NodeView 构造器/事件里 focus() 会被 PM 的焦点恢复覆盖；
 * 2) 点击兜底块改写落点——避免光标卡在不可编辑区域。
 */
export function rawBlockSettlePlugin(): Plugin {
  return new Plugin({
    view: () => ({ update: () => { const el = takePendingRawFocus(); if (el) el.focus(); } }),
    props: { handleClick: (view, pos, event) => redirectRawBlockClick(view, pos, event) },
  });
}

