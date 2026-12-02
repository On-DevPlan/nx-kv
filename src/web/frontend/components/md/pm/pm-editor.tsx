// PM 内核 React 宿主（components 层）：单一实时文档编辑器，LivePreview 双态块编辑器的
// 替身（?kernel=pm 试点开关）。方案见《md 编辑器换内核：ProseMirror 迁移路线设计》。
//   - 标题仍由 TitleArea 编辑（复用 md-panes 的结构钉实现，等高/宽度契约不动）；
//   - 正文是一个 PM EditorView：阅读即编辑，无双态切换、无逐块 textarea；
//   - 数据契约与 LivePreview 完全一致：进 body（含标题），出 joinMdBlocks(正文块)
//     （标题不写回正文，composeText 落库时再拼）。
// 边界：斜杠/块侧栏/选区浮层/查找未接 PM（mdw-* 组件原地等桥）；Ctrl+Z 走 PM
// 步骤级历史，页面级 histRef 栈对 PM 模式不再生效（宿主内消化）。
import { useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import { EditorState, TextSelection } from 'prosemirror-state';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { EditorState as EditorStateT } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, chainCommands, setBlockType, splitBlock, toggleMark } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { inputRules, textblockTypeInputRule } from 'prosemirror-inputrules';
import { TitleArea } from '../panes/md-panes.jsx';
import { joinMdBlocks, liveBodyBlocks } from '../../../modules/md/md-parse.js';
import { diffIndex } from '../../../modules/md/md-edit-ops.js';
import type { EditorApi } from '../panes/md-panes-helpers.js';
import { blockPlainText, blocksToPmDoc, pmDocToBlocks } from '../../../modules/md/pm/adapter.js';
import { filesFromDataTransfer } from '../../../modules/md/md-edit-ops.js';
import { mdMark, mdNode, mdSchema } from '../../../modules/md/pm/schema.js';
import { makeAnchor, newBlockId, reconcileBlocks } from '../../../../../shared/blocks/index.js';
import type { BlockAnchor, BlockIndexRow } from '../../../../../shared/blocks/index.js';
import 'prosemirror-view/style/prosemirror.css';
import './pm.css';

/**
 * PM 内核开关：**默认开**（2026-12-02 起，真实在用的编辑器就是 ProseMirror 内核）。
 *
 * `?kernel=legacy` 回退旧双态编辑器（MdPanes：逐块 textarea + 实时预览）——
 * 留作回退通道，不删（PM 的斜杠菜单 / 查找 / 块侧栏还在补齐中）。
 * `?kernel=pm` 仍认（与默认一致，无副作用）。
 */
export function pmKernelEnabled(): boolean {
  return !/[?&]kernel=legacy/.test(`${window.location.search}${window.location.hash}`);
}

/** 锚定闪烁的插件键（状态：当前要闪的块 id）。 */
const flashKey = new PluginKey<{ blockId: string | null }>('nxkv-flash-block');

/**
 * 锚定闪烁（P3）：把「定位」命中的块闪一下。
 *
 * 为什么用**装饰**而不是手工加 class：PM 一次 updateState 就会重绘视图，
 * 手工加的 class 会被冲掉（2026-12-02 实测：class 加上了、DOM 里查不到）。
 * 装饰是 PM 的正规做法，跟着 state 走，刷新后仍在。
 */
function flashPlugin(): Plugin {
  return new Plugin({
    key: flashKey,
    state: {
      init: () => ({ blockId: null as string | null }),
      apply(tr, value) {
        const meta = tr.getMeta(flashKey) as { blockId?: string | null } | undefined;
        if (meta && 'blockId' in meta) return { blockId: meta.blockId || null };
        return value;
      },
    },
    props: {
      decorations(state) {
        const cur = flashKey.getState(state);
        if (!cur || !cur.blockId) return null;
        const decos: Decoration[] = [];
        state.doc.forEach((node, offset) => {
          if (node.attrs?.id === cur.blockId) {
            decos.push(Decoration.node(offset, offset + node.nodeSize, { class: 'is-anchor-hit' }));
          }
        });
        return DecorationSet.create(state.doc, decos);
      },
    },
  });
}

/**
 * 块 ID 守护（P2）：每个顶层块都必须有 id（评论锚定位用）。
 *   · 缺 ID（新建块 / splitBlock 出来的）→ 补发；
 *   · 重复 ID（文档内自复制粘贴）→ 第二份起换新 ID；
 *   · 块内打字不动 id（attr 随节点存活，事务天然保留）。
 */
function blockIdsPlugin(): Plugin {
  return new Plugin({
    appendTransaction(transactions, _oldState, newState) {
      if (!transactions.some((tr) => tr.docChanged)) return null;
      const tr = newState.tr;
      let changed = false;
      const seen = new Set<string>();
      newState.doc.forEach((node, off) => {
        let id = node.attrs?.id as string | null;
        if (!id || seen.has(id)) {
          id = newBlockId();
          tr.setNodeMarkup(off, undefined, { ...node.attrs, id });
          changed = true;
        }
        seen.add(id);
      });
      return changed ? tr : null;
    },
  });
}

/**
 * 选区 → 页面浮条：{text, x, y}（与旧编辑器的 onTextSel 同形）。
 * 空选区上报 null —— 页面据此收起浮条。
 */
function reportSelection(
  view: EditorView,
  cb?: (info: { text: string; x: number; y: number } | null) => void,
): void {
  if (!cb) return;
  const sel = view.state.selection;
  if (sel.empty) {
    cb(null);
    return;
  }
  const text = view.state.doc.textBetween(sel.from, sel.to, '\n');
  if (!text.trim()) {
    cb(null);
    return;
  }
  const coords = view.coordsAtPos(sel.from);
  cb({ text, x: coords.left, y: coords.top });
}

/**
 * 光标 → 正文偏移（附件片段的落点）。
 *
 * 正文 = joinMdBlocks(块数组)，块之间隔两个换行——块起点可精确算；块内偏移用
 * **纯文本空间**（转义符会让序列化文本略长，差几字符：落点仍在同一块内，可接受）。
 */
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
      for (let i = 0; i < idx; i++) head += (blocks[i] ?? '').length + sep.length;
      const inBlock = Math.min(plain.offsetOf(pos), (blocks[idx] ?? '').length);
      result = head + inBlock;
      done = true;
    }
    idx += 1;
  });
  return result;
}

/** 插件集（工厂：宿主重建 state 时复用同一组实例形状）。 */
function buildPlugins(): Plugin[] {
  const headingRule = textblockTypeInputRule(
    /\s*^(#{1,6})\s$/,
    mdNode(mdSchema, 'heading'),
    (m) => ({ level: (m[1] ?? '#').length }),
  );
  return [
    inputRules({ rules: [headingRule] }),
    blockIdsPlugin(),
    flashPlugin(),
    keymap({
      'Mod-b': (state, dispatch) => toggleMark(mdMark(mdSchema, 'strong'))(state, dispatch),
      'Mod-i': (state, dispatch) => toggleMark(mdMark(mdSchema, 'em'))(state, dispatch),
      'Mod-e': (state, dispatch) => toggleMark(mdMark(mdSchema, 'code'))(state, dispatch),
      // 标题内 Enter：拆块后落回正文段落（Notion 口径）
      Enter: chainCommands(splitBlock, setBlockType(mdNode(mdSchema, 'paragraph'))),
    }),
    keymap({ 'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo }),
    keymap(baseKeymap),
    history(),
  ];
}

/** 正文全文偏移（body-only 空间）→ PM 文档位置（粗近似：跨 hardBreak 记 1 字）。 */
function posForOffset(doc: EditorStateT['doc'], offset: number): number {
  let acc = 0;
  let pos = 1; // doc 起点之后
  let found = offset <= 0;
  doc.forEach((block, blockOffset) => {
    if (found) return;
    if (block.type.name === 'rawBlock') {
      const len = block.content.size;
      if (acc + len >= offset) {
        pos = blockOffset + 1 + (offset - acc);
        found = true;
        return;
      }
      acc += len;
      return;
    }
    block.forEach((inline, inlineOffset) => {
      if (found) return;
      const len = inline.type.name === 'hardBreak' ? 1 : inline.text?.length ?? 0;
      if (acc + len >= offset) {
        pos = inlineOffset + (offset - acc);
        found = true;
        return;
      }
      acc += len;
    });
    if (!found) acc += 1; // 块尾越界余量（\n\n joiner 的近似）
  });
  return found ? pos : doc.content.size;
}

export interface PmEditorProps {
  title: string;
  body: string;
  onTitle?: (v: string, kind?: string) => void;
  /** kind='typing' 时第三参带块索引（P2）：评论锚与未来的保存 payload 用 */
  onBody?: (b: string, kind?: string, index?: BlockIndexRow[]) => void;
  editorApiRef?: RefObject<EditorApi | null> | null;
  docKey?: string;
  readOnly?: boolean;
  onEnterTitle?: () => void;
  /** 服务端现行块索引（docs get / localtask blocks 的 blocks）：挂载时把持久块 ID 挂回节点 */
  savedIndex?: BlockIndexRow[];
  /** 划选上报（与旧编辑器的 onTextSel 同形）：{text,x,y} —— 页面据此摆浮条（评论/复制/格式） */
  onTextSel?: (info: { text: string; x: number; y: number } | null) => void;
  /** 附件粘贴/拖入（与旧编辑器同形）：落点在正文偏移（mode='edit' + insertAt） */
  onFiles?: ((files: File[], ctx?: { mode?: string; insertAt?: number }) => void) | null;
  /** 编辑器根节点（页面要它做选区包含判断、锚点定位的 DOM 查询） */
  rootRef?: RefObject<HTMLDivElement | null>;
}

export default function PmEditor({
  title,
  body,
  onTitle,
  onBody,
  editorApiRef,
  docKey,
  readOnly = false,
  onEnterTitle,
  savedIndex,
  onTextSel,
  onFiles,
  rootRef,
}: PmEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  // 宿主上次回填给父级的正文：区分「外部改 body」（重建 doc）与「自己回显」（忽略）
  const lastEmittedRef = useRef<string | null>(null);
  const onBodyRef = useRef(onBody);
  onBodyRef.current = onBody;
  const onTextSelRef = useRef(onTextSel);
  onTextSelRef.current = onTextSel;
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;
  // 内部事务（只改块 id 的 attr）不该触发正文回写——否则页面会被标成「有未保存改动」
  const silentRef = useRef(false);
  // savedIndex 只在挂载/重建（docKey 键控）那一刻取值——页面上索引晚到不影响，
  // ref 保证它不进 effect 依赖（否则索引一变整个编辑器重建、光标丢失）。
  const savedIndexRef = useRef<BlockIndexRow[] | undefined>(savedIndex);
  savedIndexRef.current = savedIndex;
  const plugins = useMemo(buildPlugins, []);

  useEffect(() => {
    const mount = containerRef.current;
    if (!mount) return undefined;
    const doc = blocksToPmDoc(liveBodyBlocks(body), mdSchema, savedIndexRef.current);
    const view = new EditorView(mount, {
      state: EditorState.create({ doc, plugins }),
      editable: () => !readOnly,
      dispatchTransaction: (tx) => {
        const next = view.state.apply(tx);
        view.updateState(next);
        if (silentRef.current) {
          silentRef.current = false;
          return;
        }
        // 选区变了 → 上报划选（页面摆浮条：评论 / 复制 / 格式）
        if (tx.selectionSet || tx.docChanged) reportSelection(view, onTextSelRef.current);
        if (!tx.docChanged) return;
        const { blocks, index } = pmDocToBlocks(next.doc);
        const out = joinMdBlocks(blocks);
        lastEmittedRef.current = out;
        onBodyRef.current?.(out, 'typing', index);
      },
      // 附件粘贴 / 拖入：走页面同一套上传 + 片段插入（mode='edit' + 正文偏移落点）
      handlePaste: (v, event) => {
        const files = filesFromDataTransfer(event.clipboardData);
        if (!files.length) return false;
        event.preventDefault();
        onFilesRef.current?.(files, { mode: 'edit', insertAt: bodyOffsetOf(v) });
        return true;
      },
      handleDrop: (v, event) => {
        const dt = event.dataTransfer;
        const files = dt ? filesFromDataTransfer(dt) : [];
        if (!files.length) return false;
        event.preventDefault();
        onFilesRef.current?.(files, { mode: 'edit', insertAt: bodyOffsetOf(v) });
        return true;
      },
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // body 只在挂载时取初值；后续同步走下面的外部变更 effect（docKey 重建实例）
    // eslint 无 exhaustive-deps 插件（仓库口径）；重建由 docKey 键控
  }, [docKey, plugins, readOnly]);

  // savedIndex 晚到（页面把块索引 fetch 回来）：把**持久块 ID** 挂到已有节点上。
  //
  // 为什么不用重建 doc：编辑器已挂载（用户可能已经在打字）——重建会丢光标与撤销栈。
  // 只改顶层块的 id attr（正文文本一个字不动），并抑制正文回写（否则页面被误标「未保存」）。
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !savedIndex?.length) return;
    const { blocks } = pmDocToBlocks(view.state.doc);
    const rows = reconcileBlocks(savedIndex, blocks);
    const tr = view.state.tr;
    let changed = false;
    let seq = 0;
    view.state.doc.forEach((node, off) => {
      const want = rows[seq]?.blockId;
      seq += 1;
      if (want && node.attrs?.id !== want) {
        tr.setNodeMarkup(off, undefined, { ...node.attrs, id: want });
        changed = true;
      }
    });
    if (!changed) return;
    silentRef.current = true;
    view.dispatch(tr);
  }, [savedIndex]);

  // 外部改 body（页面撤销栈 / 加载新 doc）：序列化对比，不同才重建 doc 并保光标
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const mine = joinMdBlocks(pmDocToBlocks(view.state.doc).blocks);
    if (body === mine || body === lastEmittedRef.current) return;
    lastEmittedRef.current = body;
    const nextDoc = blocksToPmDoc(liveBodyBlocks(body), mdSchema, savedIndexRef.current);
    const head = Math.min(view.state.selection.head, nextDoc.content.size - 1);
    // 先换内容，再按**事务后的文档**定位光标（setSelection 的 selection 必须
    // 属于当前 doc —— 用换文档前解析出的位置会抛 RangeError，探针实锤）。
    view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, nextDoc.content));
    const target = Math.max(0, Math.min(head, view.state.doc.content.size - 1));
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(target))));
    view.focus();
  }, [body]);

  useImperativeHandle(editorApiRef, () => ({
    focus() {
      viewRef.current?.focus();
    },
    format(op: string) {
      const view = viewRef.current;
      if (!view) return;
      const mark =
        op === 'bold' ? mdMark(mdSchema, 'strong')
        : op === 'italic' ? mdMark(mdSchema, 'em')
        : op === 'code' ? mdMark(mdSchema, 'code')
        : null;
      if (mark) toggleMark(mark)(view.state, view.dispatch);
    },
    /**
     * 划选锚（P3）：当前选区 → 评论锚（blockId + 纯文本空间 range + quote）。
     * 选区跨块时归入起点所在块（截到块尾）；空选区/无 id 返回 null。
     * target 由调用方补（只有页面知道这份正文是 task 还是 ref）。
     */
    selectionAnchor(): BlockAnchor | null {
      const view = viewRef.current;
      if (!view) return null;
      const { from, to } = view.state.selection;
      if (from === to) return null;
      let picked: { off: number; node: typeof view.state.doc.content.firstChild } | null = null;
      view.state.doc.forEach((node, off) => {
        if (picked) return;
        if (from >= off && from < off + node.nodeSize) picked = { off, node };
      });
      const hit = picked as { off: number; node: NonNullable<typeof view.state.doc.content.firstChild> } | null;
      if (!hit) return null;
      const blockId = String(hit.node.attrs?.id || '');
      if (!blockId) return null;
      const plain = blockPlainText(hit.node, hit.off);
      const a = plain.offsetOf(from);
      const b = plain.offsetOf(to);
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      if (end <= start) return null;
      return makeAnchor({ blockId, text: plain.text, start, end });
    },
    /** 锚定闪烁（P3）：闪一下指定块（评论「定位」跳转用） */
    flashBlock(blockId: string) {
      const view = viewRef.current;
      if (!view || !blockId) return;
      view.dispatch(view.state.tr.setMeta(flashKey, { blockId }));
      window.setTimeout(() => {
        const v = viewRef.current;
        if (v) v.dispatch(v.state.tr.setMeta(flashKey, { blockId: null }));
      }, 1800);
    },
    /** 页面级撤销栈（PM 模式下外部回写 body）：把 diff 偏移映射回 PM 光标 */
    caretFromDiff(prev: string, next: string) {
      const view = viewRef.current;
      if (!view) return;
      const idx = diffIndex(stripTitle(prev), stripTitle(next));
      const pos = posForOffset(view.state.doc, idx);
      view.focus();
      view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
    },
    // eslint 无 exhaustive-deps；ref 稳定，无闭包过期面
  }), []);

  return (
    // 外层 .mdw-lp = legacy 实时预览的滚动根（flex:1 / overflow:auto）：
    // 少了它，.mdw-lp-sheet 的 max-width:720 + margin:auto 不生效——内容会塌成
    // 撑满文字的窄柱、左右各留一大片空白（2026-12-02 实测：塌成 358px）。
    <div className="mdw-lp mdw-pm-host" ref={rootRef as RefObject<HTMLDivElement | null> | undefined}>
      <div className="mdw-lp-sheet">
        <TitleArea
          className="mdw-lp-title"
          value={title}
          placeholder="无标题"
          onTitle={onTitle}
          onEnter={() => {
            if (onEnterTitle) onEnterTitle();
            else viewRef.current?.focus();
          }}
        />
        <div className={`mdw-pm-view${readOnly ? ' is-readonly' : ''}`} ref={containerRef} />
      </div>
    </div>
  );
}

/** 全文正文剥标题（caretFromDiff 的 diff 空间与 PM 文档对齐）。 */
function stripTitle(src: string): string {
  return joinMdBlocks(liveBodyBlocks(src));
}
