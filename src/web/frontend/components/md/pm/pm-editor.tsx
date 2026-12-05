import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { EditorState, TextSelection } from 'prosemirror-state';
import { Plugin } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { Node as PmNode } from 'prosemirror-model';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { inputRules } from 'prosemirror-inputrules';
import TitleArea from '../editor/title-area.js';
import type { EditorApi, FileDropCtx, SelectionInfo } from '../editor/types.js';
import { createRawBlockView, refreshRawBlockViews } from '../editor/raw-block-view.js';
import {
  anchorMarksKey, anchorMarksPlugin, blockIdsPlugin, findKey, findMatches, findPlugin,
  flashKey, flashPlugin, overlayKeysPlugin,
} from '../editor/pm-plugins.js';
import type { AnchorMark } from '../editor/pm-plugins.js';
import { blockById, insertBlockAfter, rawBlockKeymap, rawBlockSettlePlugin, runBlockOp } from '../editor/block-ops.js';
import { EditorFindBar } from '../shell/find-bar.jsx';
import { slashOverlayKey, SlashMenu } from '../menus/slash-menu.jsx';
import type { SlashItem } from '../menus/slash-menu.jsx';
import AttachPicker, { useAttachPicker } from '../attachments/attach-picker.jsx';
import type { AttachHost } from '../attachments/attach-picker.jsx';
import type { Attachment } from '../attachments/attach-common.js';
import { joinMdBlocks, liveBodyBlocks } from '../../../modules/md/md-parse.js';
import { diffIndex, filesFromDataTransfer, filterSlashCmds, stripBlockPrefix } from '../../../modules/md/md-edit-ops.js';
import { blockPlainText, blocksToPmDoc, pmDocToBlocks } from '../../../modules/md/pm/adapter.js';
import { buildMdInputRules } from '../../../modules/md/pm/input-rules.js';
import { mdMark, mdNode, mdSchema } from '../../../modules/md/pm/schema.js';
import { makeAnchor, reconcileBlocks } from '../../../../../shared/blocks/index.js';
import type { BlockIndexRow } from '../../../../../shared/blocks/index.js';
import { createComboGate } from '../../../modules/md/doc-keys.js';
import 'prosemirror-view/style/prosemirror.css';
import './pm.css';

export interface PmEditorProps {
  title: string;
  body: string;
  onTitle?: (v: string, kind?: string) => void;
  onBody?: (b: string, kind?: string, index?: BlockIndexRow[]) => void;
  editorApiRef?: RefObject<EditorApi | null> | null;
  docKey?: string;
  readOnly?: boolean;
  onEnterTitle?: () => void;
  savedIndex?: BlockIndexRow[];
  onTextSel?: ((info: SelectionInfo | null) => void) | null;
  onFiles?: ((files: File[], ctx?: FileDropCtx) => void) | null;
  rootRef?: RefObject<HTMLDivElement | null>;
  anchorMarks?: AnchorMark[];
  onAnchorClick?: (cid: number) => void;
  onSave?: (() => void) | null;
  attachments?: Attachment[];
  attachHost?: AttachHost | null;
  hideTitle?: boolean;
  onCloseSelMenu?: (() => void) | null;
}

interface SlashState {
  kind: 'slash' | 'attach';
  query: string;
  items: SlashItem[];
  active: number;
  x: number;
  y: number;
  from: number;
  to: number;
}

interface BlockMenuState { id: string; x: number; y: number }

const blockIdAt = (state: EditorState, pos = state.selection.head): string => {
  let id = '';
  state.doc.forEach((node, off) => { if (pos >= off && pos <= off + node.nodeSize) id = String(node.attrs?.id || ''); });
  return id;
};
function buildPlugins(
  onSave: () => void,
  onFind: () => void,
  onBlock: (op: string) => boolean,
  onOverlayKey: (event: KeyboardEvent) => boolean,
): Plugin[] {
  const saveGate = createComboGate();
  return [
    overlayKeysPlugin(onOverlayKey),
    inputRules({ rules: buildMdInputRules(mdSchema) }),
    // rawBlock autoEdit 聚焦/落光标收尾：必须在 PM 焦点恢复之后同步执行（见 raw-block-view.ts）
    rawBlockSettlePlugin(),
    blockIdsPlugin(), flashPlugin(), anchorMarksPlugin(), findPlugin(),
    keymap({
      'Mod-s': (_state, dispatch) => {
        if (!dispatch) return false;
        if (saveGate('save', Date.now())) onSave();
        return true;
      },
      'Mod-f': (_state, dispatch) => {
        if (!dispatch) return false;
        onFind();
        return true;
      },
      'Mod-b': (state, dispatch) => toggleMark(mdMark(mdSchema, 'strong'))(state, dispatch),
      'Mod-i': (state, dispatch) => toggleMark(mdMark(mdSchema, 'em'))(state, dispatch),
      'Mod-e': (state, dispatch) => toggleMark(mdMark(mdSchema, 'code'))(state, dispatch),
      'Alt-ArrowUp': (_state, dispatch) => !!dispatch && onBlock('up'),
      'Alt-ArrowDown': (_state, dispatch) => !!dispatch && onBlock('down'),
      'Alt-Enter': (_state, dispatch) => !!dispatch && onBlock('insert'),
      ...rawBlockKeymap(),
    }),
    keymap({ 'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo }),
    keymap(baseKeymap), history(),
  ];
}

function bodyOffsetOf(view: EditorView): number {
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

function posForOffset(doc: EditorState['doc'], offset: number): number {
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

function selectionInfo(view: EditorView): SelectionInfo | null {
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

export default function PmEditor({
  title, body, onTitle, onBody, editorApiRef, docKey, readOnly = false, onEnterTitle,
  savedIndex, onTextSel, onFiles, rootRef, anchorMarks, onAnchorClick, onSave,
  attachments = [], attachHost = null, hideTitle = false, onCloseSelMenu,
}: PmEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastEmittedRef = useRef<string | null>(null);
  const onBodyRef = useRef(onBody);
  onBodyRef.current = onBody;
  const onTextSelRef = useRef(onTextSel);
  onTextSelRef.current = onTextSel;
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const onAnchorClickRef = useRef(onAnchorClick);
  onAnchorClickRef.current = onAnchorClick;
  const onCloseSelMenuRef = useRef(onCloseSelMenu);
  onCloseSelMenuRef.current = onCloseSelMenu;
  const silentRef = useRef(false);
  const savedIndexRef = useRef(savedIndex);
  savedIndexRef.current = savedIndex;
  const selectionRef = useRef<SelectionInfo | null>(null);
  const slashRef = useRef<SlashState | null>(null);
  const [slash, setSlash] = useState<SlashState | null>(null);
  const [blockMenu, setBlockMenu] = useState<BlockMenuState | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const setSlashBoth = (next: SlashState | null) => { slashRef.current = next; setSlash(next); };
  const overlayKeyRef = useRef<(event: KeyboardEvent) => boolean>(() => false);
  const plugins = useMemo(() => buildPlugins(
    () => onSaveRef.current?.(),
    () => { setFindOpen(true); requestAnimationFrame(() => findInputRef.current?.focus()); },
    (op) => {
      const view = viewRef.current;
      if (!view) return false;
      const id = blockIdAt(view.state);
      if (!id) return false;
      if (op === 'insert') insertBlockAfter(view, id);
      else runBlockOp(view, id, op);
      return true;
    },
    (event) => overlayKeyRef.current(event),
  ), []);
  // NodeView ctor 必须引用稳定：换 nodeViews 会重建所有块，点击/双击打到已被换掉的 DOM 上。
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const nodeViews = useMemo(() => {
    const RawBlockView = createRawBlockView(() => attachmentsRef.current);
    return { rawBlock: (node: PmNode, view: EditorView, getPos: () => number | undefined) => new RawBlockView(node, view, getPos) };
  }, []);

  const picker = useAttachPicker({
    host: attachHost,
    itemsOverride: attachments,
    onInsert: ({ embed, at, caret }) => {
      const view = viewRef.current;
      if (!view) return;
      const tr = view.state.tr.replaceWith(at, caret, mdSchema.text(embed));
      view.dispatch(tr);
      view.focus();
    },
  });

  const inspectTrigger = (view: EditorView) => {
    const { $from } = view.state.selection;
    if ($from.parent.type.name !== 'paragraph' && $from.parent.type.name !== 'heading') {
      if (slashRef.current) setSlashBoth(null);
      return;
    }
    const before = $from.parent.textBetween(0, $from.parentOffset, '\n');
    const match = /(^|\s)([@/])([a-z0-9]*)$/i.exec(before);
    if (!match) {
      if (slashRef.current) setSlashBoth(null);
      return;
    }
    const kind = match[2] === '@' ? 'attach' : 'slash';
    if (kind === 'slash' && match[1]) {
      if (slashRef.current) setSlashBoth(null);
      return;
    }
    const query = match[3] ?? '';
    const from = $from.start() + (match.index ?? 0) + (match[1] ?? '').length;
    const to = $from.pos;
    const coords = view.coordsAtPos($from.pos);
    const items = kind === 'slash' ? filterSlashCmds(query) : [];
    const cur = slashRef.current;
    if (cur && cur.kind === kind && cur.from === from && cur.to === to && cur.query === query) return;
    const next: SlashState = { kind, query, items, active: 0, x: coords.left, y: coords.bottom + 8, from, to };
    if (kind === 'attach') picker.open({ index: 0, at: from, caret: to, x: coords.left, y: coords.bottom + 8 });
    setSlashBoth(next);
  };

  useEffect(() => {
    const mount = containerRef.current;
    if (!mount) return undefined;
    const doc = blocksToPmDoc(liveBodyBlocks(body), mdSchema, savedIndexRef.current);
    const view = new EditorView(mount, {
      state: EditorState.create({ doc, plugins }),
      editable: () => !readOnly,
      nodeViews,
      dispatchTransaction: (tx) => {
        const next = view.state.apply(tx);
        view.updateState(next);
        if (silentRef.current) { silentRef.current = false; return; }
        if (tx.selectionSet || tx.docChanged) {
          const info = selectionInfo(view);
          selectionRef.current = info;
          onTextSelRef.current?.(info);
          if (!info) onCloseSelMenuRef.current?.();
        }
        if (!tx.docChanged) return;
        const { blocks, index } = pmDocToBlocks(next.doc);
        const out = joinMdBlocks(blocks);
        lastEmittedRef.current = out;
        onBodyRef.current?.(out, 'typing', index);
        inspectTrigger(view);
      },
      handlePaste: (v, event) => {
        const files = filesFromDataTransfer(event.clipboardData);
        if (!files.length) return false;
        event.preventDefault();
        onFilesRef.current?.(files, { mode: 'edit', insertAt: bodyOffsetOf(v) });
        return true;
      },
      // 复制/剪切吸附回 markdown 源码（带 ** > - 等标记），口径同 selectionInfo.markdown
      clipboardTextSerializer: (slice) => joinMdBlocks(pmDocToBlocks(mdSchema.node('doc', null, slice.content)).blocks),
      handleDrop: (v, event) => {
        const list = filesFromDataTransfer(event.dataTransfer);
        if (!list.length) return false;
        event.preventDefault();
        onFilesRef.current?.(list, { mode: 'edit', insertAt: bodyOffsetOf(v) });
        return true;
      },
      handleClick: (_v, _pos, event) => {
        const cid = (event.target as HTMLElement | null)?.closest?.('[data-cid]')?.getAttribute('data-cid');
        if (!cid) return false;
        onAnchorClickRef.current?.(Number(cid));
        return true;
      },
    });
    viewRef.current = view;
    const onContextMenu = (event: MouseEvent) => {
      const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
      const id = hit ? blockIdAt(view.state, hit.pos) : '';
      if (!id) return;
      event.preventDefault();
      setBlockMenu({ id, x: event.clientX, y: event.clientY });
    };
    mount.addEventListener('contextmenu', onContextMenu);
    return () => {
      mount.removeEventListener('contextmenu', onContextMenu);
      view.destroy();
      viewRef.current = null;
    };
  }, [docKey, plugins, readOnly]);

  // 依赖走内容指纹：attachments 每渲染都是新数组，直接依赖会每次都刷新块 DOM。
  const attachKey = useMemo(() => attachments.map((a) => `${a.id ?? ''}:${a.name ?? ''}:${a.url ?? ''}`).join('|'), [attachments]);
  useEffect(() => { refreshRawBlockViews(); }, [attachKey]);

  useEffect(() => {
    if (!blockMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as Element | null)?.closest?.('.mdw-pm-block-menu')) setBlockMenu(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setBlockMenu(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [blockMenu]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !savedIndex?.length) return;
    const rows = reconcileBlocks(savedIndex, pmDocToBlocks(view.state.doc).blocks);
    const tr = view.state.tr;
    let changed = false;
    let seq = 0;
    view.state.doc.forEach((node, off) => {
      const want = rows[seq++]?.blockId;
      if (want && node.attrs?.id !== want) {
        tr.setNodeMarkup(off, undefined, { ...node.attrs, id: want });
        changed = true;
      }
    });
    if (changed) { silentRef.current = true; view.dispatch(tr); }
  }, [savedIndex]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const tr = view.state.tr;
    tr.setMeta(anchorMarksKey, Array.isArray(anchorMarks) ? anchorMarks : []);
    tr.setMeta('addToHistory', false);
    view.dispatch(tr);
  }, [anchorMarks]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const mine = joinMdBlocks(pmDocToBlocks(view.state.doc).blocks);
    if (body === mine || body === lastEmittedRef.current) return;
    lastEmittedRef.current = body;
    const nextDoc = blocksToPmDoc(liveBodyBlocks(body), mdSchema, savedIndexRef.current);
    const head = Math.min(view.state.selection.head, nextDoc.content.size - 1);
    view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, nextDoc.content));
    const target = Math.max(0, Math.min(head, view.state.doc.content.size - 1));
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(target))));
  }, [body]);

  const matches = useMemo(() => findMatches(viewRef.current?.state.doc || blocksToPmDoc(liveBodyBlocks(body)), findQuery), [body, findQuery]);
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch(view.state.tr.setMeta(findKey, { query: findQuery, index: findIndex }).setMeta('addToHistory', false));
  }, [findQuery, findIndex]);
  useEffect(() => { if (findOpen) findInputRef.current?.focus(); }, [findOpen]);

  const jumpFind = (delta: number) => {
    if (!matches.length) return;
    const index = (findIndex + delta + matches.length) % matches.length;
    setFindIndex(index);
    const hit = matches[index];
    const view = viewRef.current;
    if (!view || !hit) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, hit.from, hit.to)));
    view.dom.querySelector('.mdw-pm-find-hit.is-current')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    view.focus();
  };

  const formatSelection = (op: string) => {
    const view = viewRef.current;
    if (!view) return;
    const markName = op === 'bold' ? 'strong' : op === 'italic' ? 'em' : op === 'code' ? 'code' : op === 'strike' ? 'strike' : op === 'highlight' ? 'highlight' : '';
    if (markName) toggleMark(mdMark(mdSchema, markName))(view.state, view.dispatch);
    else if (op === 'link') {
      const { from, to } = view.state.selection;
      view.dispatch(view.state.tr.addMark(from, to, mdMark(mdSchema, 'link').create({ href: 'https://', kind: 'ext' })));
    }
  };

  const turnBlock = (id: string, turnId: string) => {
    const view = viewRef.current;
    if (!view) return;
    const hit = blockById(view.state.doc, id);
    if (!hit) return;
    const plain = stripBlockPrefix(hit.node.textContent);
    let node: PmNode;
    if (turnId === 'h2' || turnId === 'h3') {
      node = mdNode(mdSchema, 'heading').create({ id: hit.node.attrs.id, level: turnId === 'h2' ? 2 : 3 }, mdSchema.text(plain));
    } else if (turnId === 'ul' || turnId === 'todo' || turnId === 'quote') {
      const prefix = turnId === 'ul' ? '- ' : turnId === 'todo' ? '- [ ] ' : '> ';
      node = mdNode(mdSchema, 'rawBlock').create({ id: hit.node.attrs.id, syntax: turnId === 'quote' ? 'quote' : 'list' }, mdSchema.text(prefix + plain));
    } else {
      node = mdNode(mdSchema, 'paragraph').create({ id: hit.node.attrs.id }, mdSchema.text(plain));
    }
    view.dispatch(view.state.tr.replaceWith(hit.pos, hit.pos + hit.node.nodeSize, node));
  };

  useImperativeHandle(editorApiRef, () => ({
    focus: () => viewRef.current?.focus(),
    format: formatSelection,
    turn: (turnId) => {
      const view = viewRef.current;
      if (!view) return;
      const { $from } = view.state.selection;
      let id = '';
      view.state.doc.forEach((node, offset) => {
        if ($from.pos >= offset && $from.pos <= offset + node.nodeSize) id = String(node.attrs?.id || '');
      });
      if (id) turnBlock(id, turnId);
    },
    openFind: () => { setFindOpen(true); requestAnimationFrame(() => findInputRef.current?.focus()); },
    insertAtCursor: (text) => {
      const view = viewRef.current;
      if (view) view.dispatch(view.state.tr.insertText(text));
    },
    caretFromDiff: (prev, next) => {
      const view = viewRef.current;
      if (!view) return;
      const idx = diffIndex(stripTitle(prev), stripTitle(next));
      const pos = posForOffset(view.state.doc, idx);
      view.focus();
      view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
    },
    selectionAnchor: () => {
      const view = viewRef.current;
      if (!view) return null;
      const { from, to } = view.state.selection;
      if (from === to) return null;
      let picked: { off: number; node: PmNode } | null = null;
      view.state.doc.forEach((node, off) => {
        if (!picked && from >= off && from < off + node.nodeSize) picked = { off, node };
      });
      const hit = picked as { off: number; node: PmNode } | null;
      if (!hit?.node.attrs?.id) return null;
      const plain = blockPlainText(hit.node, hit.off);
      const a = plain.offsetOf(from);
      const b = plain.offsetOf(to);
      if (Math.min(a, b) === Math.max(a, b)) return null;
      return makeAnchor({ blockId: String(hit.node.attrs.id), text: plain.text, start: Math.min(a, b), end: Math.max(a, b) });
    },
    flashBlock: (blockId) => {
      const view = viewRef.current;
      if (!view || !blockId) return;
      view.dispatch(view.state.tr.setMeta(flashKey, { blockId }));
      window.setTimeout(() => viewRef.current?.dispatch(viewRef.current.state.tr.setMeta(flashKey, { blockId: null })), 1800);
    },
    deleteSelection: () => {
      const view = viewRef.current;
      if (!view || view.state.selection.empty) return false;
      view.dispatch(view.state.tr.deleteSelection());
      return true;
    },
    copySelection: () => selectionRef.current?.markdown || (viewRef.current ? selectionInfo(viewRef.current)?.markdown : '') || '',
  }), []);

  const applySlash = (cmd: SlashItem) => {
    const view = viewRef.current;
    const cur = slashRef.current;
    if (!view || !cur) return;
    const tr = view.state.tr.delete(cur.from, cur.to);
    const pos = cur.from;
    if (cmd.turn === 'h2' || cmd.turn === 'h3') {
      tr.setBlockType(pos, pos, mdNode(mdSchema, 'heading'), { level: cmd.turn === 'h2' ? 2 : 3 });
    } else if (cmd.turn === 'ul' || cmd.turn === 'todo' || cmd.turn === 'quote') {
      const prefix = cmd.turn === 'ul' ? '- ' : cmd.turn === 'todo' ? '- [ ] ' : '> ';
      const node = mdNode(mdSchema, 'rawBlock').create({ syntax: cmd.turn === 'quote' ? 'quote' : 'list' }, mdSchema.text(prefix));
      tr.replaceWith(pos, pos + tr.doc.resolve(pos).parent.nodeSize, node);
    } else if (cmd.insert) {
      const syntax = cmd.id === 'table' ? 'table' : cmd.id === 'math' ? 'math' : cmd.id === 'hr' ? 'divider' : 'unknown';
      const node = mdNode(mdSchema, 'rawBlock').create({ syntax }, mdSchema.text(String(cmd.insert)));
      tr.replaceWith(pos, pos + tr.doc.resolve(pos).parent.nodeSize, node);
    } else if (cmd.format) {
      const name = cmd.format === 'bold' ? 'strong' : cmd.format === 'italic' ? 'em' : cmd.format === 'strike' ? 'strike' : 'code';
      tr.addMark(pos, pos, mdMark(mdSchema, name).create());
      if (cmd.format === 'link') tr.insertText('链接', pos);
    }
    view.dispatch(tr);
    setSlashBoth(null);
    view.focus();
  };

  overlayKeyRef.current = (event) => slashOverlayKey(event, slashRef, setSlashBoth, applySlash);

  return (
    <div className="mdw-lp mdw-pm-host" ref={rootRef}>
      <div className="mdw-lp-sheet">
        {findOpen && (
          <EditorFindBar
            query={findQuery}
            setQuery={(q) => { setFindQuery(q); setFindIndex(0); }}
            index={findIndex}
            total={matches.length}
            onNext={() => jumpFind(1)}
            onPrev={() => jumpFind(-1)}
            onClose={() => { setFindOpen(false); setFindQuery(''); viewRef.current?.focus(); }}
            inputRef={findInputRef}
          />
        )}
        {!hideTitle && (
          <TitleArea
            className="mdw-lp-title"
            value={title}
            placeholder="无标题"
            onTitle={onTitle}
            readOnly={readOnly}
            onEnter={() => { if (onEnterTitle) onEnterTitle(); else viewRef.current?.focus(); }}
          />
        )}
        <div className={`mdw-pm-view${readOnly ? ' is-readonly' : ''}`} ref={containerRef} />
      </div>
      {slash?.kind === 'slash' && (
        <SlashMenu
          items={slash.items}
          active={slash.active}
          onHover={(active) => setSlashBoth({ ...slash, active })}
          onPick={applySlash}
          style={{ left: slash.x, top: slash.y }}
        />
      )}
      {picker.menu && (
        <AttachPicker
          items={picker.items}
          query={picker.menu.query}
          onQuery={picker.setQuery}
          active={picker.active}
          onHover={picker.move}
          onPick={picker.pick}
          loading={picker.menu.loading}
          error={picker.menu.error}
          position={{ left: picker.menu.x, top: picker.menu.y }}
          host={attachHost}
          onReload={picker.reload}
        />
      )}
      {blockMenu && (
        <div className="mdw-pm-block-menu" style={{ left: blockMenu.x, top: blockMenu.y }} role="menu" onMouseDown={(e) => e.preventDefault()}>
          {(['text', 'h2', 'h3', 'ul', 'todo', 'quote'] as const).map((id, idx) => (
            <button key={id} type="button" role="menuitem" onClick={() => { turnBlock(blockMenu.id, id); setBlockMenu(null); }}>
              {['正文', '标题', '小标题', '列表', '待办', '引用'][idx]}
            </button>
          ))}
          <button type="button" role="menuitem" onClick={() => { runBlockOp(viewRef.current!, blockMenu.id, 'up'); setBlockMenu(null); }}>上移</button>
          <button type="button" role="menuitem" onClick={() => { runBlockOp(viewRef.current!, blockMenu.id, 'down'); setBlockMenu(null); }}>下移</button>
          <button type="button" role="menuitem" onClick={() => { runBlockOp(viewRef.current!, blockMenu.id, 'duplicate'); setBlockMenu(null); }}>复制块</button>
          <button type="button" role="menuitem" className="danger" onClick={() => { runBlockOp(viewRef.current!, blockMenu.id, 'delete'); setBlockMenu(null); }}>删除块</button>
        </div>
      )}
    </div>
  );
}

function stripTitle(src: string) { return joinMdBlocks(liveBodyBlocks(src)); }
