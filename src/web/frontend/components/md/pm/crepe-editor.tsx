// M6：crepe 整包宿主 + nx-kv 对接桥（由 pm-editor-host 按开关/默认挂载）。
// 已接：body/onBody 回路、外部正文同步、附件图 proxyDomURL、Mod-s 保存、文件粘贴/拖拽、editorApi、标题框（正文剥标题行）、
//       选区菜单、评论锚、Mod-f 查找条、@ 附件面板、尾段 trailing。crepe 整包由宿主懒加载。
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { Crepe } from '@milkdown/crepe';
// frame=变量表，common=全部组件样式（toolbar/CodeMirror/slash/图片块…）——缺一不可。
// 不引 frame-dark：它把 .milkdown 变量无条件改成暗色（#1a1a1a），面板是纯亮色界面
import '@milkdown/crepe/theme/frame.css';
import '@milkdown/crepe/theme/common/style.css';
import { editorViewCtx, editorViewOptionsCtx, parserCtx, schemaCtx, serializerCtx } from '@milkdown/kit/core';
import { $prose } from '@milkdown/kit/utils';
import { Plugin } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { toggleMark } from '@milkdown/prose/commands';
// 官方尾段插件：文档末尾不是段落/标题就补一个空段——图片/代码块在末尾时下方仍可点击续写
import { trailing } from '@milkdown/kit/plugin/trailing';
import { looksLikeFileId } from '../../../../../shared/attach.js';
import { joinMdBlocks, liveBodyBlocks } from '../../../modules/md/md-parse.js';
import TitleArea from '../editor/title-area.js';
import type { EditorApi, FileDropCtx, SelectionInfo } from '../editor/types.js';
import type { Node as PmNode } from '@milkdown/prose/model';
import { anchorKey, anchorNodeDom, anchorPlugin } from './crepe-ext/anchor.js';
import type { AnchorMark, BlockText } from './crepe-ext/anchor.js';
import type { BlockIndexRow } from '../../../../../shared/blocks/index.js';
import { createSelEmitter } from '../editor/sel-emit.js';
import type { SelEmitter } from '../editor/sel-emit.js';
import { highlightInputRule, highlightSchema, remarkHighlight } from './crepe-ext/highlight.js';
import { findPlugin } from './crepe-ext/find.js';
import { useCrepeFind } from './crepe-ext/use-find.js';
import { attachTriggerPlugin, insertEmbed } from './crepe-ext/attach-trigger.js';
import type { AttachTriggerPos } from './crepe-ext/attach-trigger.js';
import { keepNxkvHref } from './crepe-ext/link-href.js';
import AttachPicker, { useAttachPicker } from '../attachments/attach-picker.jsx';
import type { AttachHost } from '../attachments/attach-picker.jsx';
import type { Attachment } from '../attachments/attach-common.js';
import { openAttachmentPreview } from '../../../modules/md/lightbox.js';
import { EditorFindBar } from '../shell/find-bar.jsx';
import './crepe.css';

// crepe 的 mark 名与旧栈不同（em / code_inline），按候选顺序取第一个存在的
const MARK_ALIASES: Record<string, string[]> = {
  bold: ['strong'],
  italic: ['em', 'emphasis'],
  strike: ['strike', 'strikethrough'],
  code: ['code_inline', 'code'],
};

// 旧栈同口径：正文首个 `# ` 行是标题，归上方标题框管——画布不显示、emit 也不含它
const stripTitle = (src: string): string => joinMdBlocks(liveBodyBlocks(src));

interface CrepeEditorProps {
  body: string;
  docKey?: string;
  onBody?: (b: string, kind?: string) => void;
  /** composer 无标题；任务/文档页的标题都在正文首行，剥出后由标题框单独管（旧栈 hideTitle 同口径） */
  hideTitle?: boolean;
  title?: string;
  onTitle?: (v: string, kind?: string) => void;
  onFiles?: ((files: File[], ctx?: FileDropCtx) => void) | null;
  onSave?: (() => void) | null;
  editorApiRef?: RefObject<EditorApi | null> | null;
  onTextSel?: ((info: SelectionInfo | null) => void) | null;
  onCloseSelMenu?: (() => void) | null;
  anchorMarks?: AnchorMark[];
  savedIndex?: BlockIndexRow[];
  onAnchorClick?: (cid: number) => void;
  attachments?: Attachment[];
  attachHost?: AttachHost | null;
}

export default function CrepeEditor({
  body, docKey = '', onBody, hideTitle = false, title = '', onTitle, onFiles, onSave, editorApiRef,
  onTextSel, onCloseSelMenu, anchorMarks, savedIndex, onAnchorClick, attachments = [], attachHost = null,
}: CrepeEditorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const crepeRef = useRef<Crepe | null>(null);
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const onBodyRef = useRef(onBody);
  onBodyRef.current = onBody;
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  // crepe 当前正文（自身 emit 的最新值）：外部 body 变化靠它判重，避免回声同步
  const onTextSelRef = useRef(onTextSel);
  onTextSelRef.current = onTextSel;
  const onCloseSelMenuRef = useRef(onCloseSelMenu);
  onCloseSelMenuRef.current = onCloseSelMenu;
  const viewRef = useRef<EditorView | null>(null);
  const selRef = useRef<SelectionInfo | null>(null);
  const emitterRef = useRef<SelEmitter | null>(null);
  const onAnchorClickRef = useRef(onAnchorClick);
  onAnchorClickRef.current = onAnchorClick;
  const blockTextRef = useRef<BlockText>((node) => node.textContent);
  // crepe 当前正文（自身 emit 的最新值，**归一化形态**）：外部 body 变化靠它判重，避免回声同步。
  // 两侧必须同形——曾出现比对侧单独 stripTitle 而 lastMdRef 存原文的错位：引用块带空段
  // （序列化成 <br />）这类结构 split/join 非恒等 → 打字中被误判成外部改动 → replaceWith 回灌，
  // 新敲的空段被吞、光标弹回块尾（「块内多次换行自动回退」的根因）。
  const lastMdRef = useRef(stripTitle(body));
  const readyRef = useRef<Promise<unknown> | null>(null);
  const openFindRef = useRef<(() => void) | null>(null);
  const attachOpenRef = useRef<((pos: AttachTriggerPos) => void) | null>(null);
  const attachLastKeyRef = useRef('');
  const imgToolRef = useRef<HTMLDivElement | null>(null);
  const syncImgToolRef = useRef<() => void>(() => {});

  // @ 附件面板：取数/过滤/键盘都归 useAttachPicker（与旧栈同一个 hook），只把插入换成 crepe 节点
  const picker = useAttachPicker({
    host: attachHost,
    itemsOverride: attachments,
    onInsert: ({ embed, at, caret }) => {
      const crepe = crepeRef.current;
      if (crepe) insertEmbed(crepe, embed, at, caret);
    },
  });
  attachOpenRef.current = (pos) => picker.open({ index: 0, ...pos });
  const find = useCrepeFind(crepeRef, body);
  openFindRef.current = find.openFind;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    // StrictMode（dev）会 mount→unmount→mount：前一个实例的 create 是异步的，
    // 两个实例往同一 root 写 DOM 会互相破坏。每次挂载用私有容器承载 crepe，
    // 清理时整棵拔掉——竞态发生在已脱离的 DOM 上，互不相碰。
    const host = document.createElement('div');
    root.replaceChildren(host);
    const crepe = new Crepe({
      root: host,
      defaultValue: stripTitle(bodyRef.current),
      features: { [Crepe.Feature.TopBar]: false, [Crepe.Feature.AI]: false, [Crepe.Feature.Toolbar]: false },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: '输入正文，“/” 唤起菜单' },
        // 附件图：正文里 src 是裸 fileId（nx-kv 约定），展示层映射成取文件接口，
        // attrs.src 仍是 fileId——序列化字节不动
        [Crepe.Feature.ImageBlock]: {
          proxyDomURL: (url) => (looksLikeFileId(url) ? `/api/file/content/${url}` : url),
        },
      },
    });
    crepeRef.current = crepe;
    // Mod-s / Mod-f：与旧栈一致由编辑器吃掉（preventDefault 后全局 save-shortcut 不再重复触发）
    const savePlugin = $prose(() => new Plugin({
      props: {
        handleKeyDown: (_view, event) => {
          if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
          const key = event.key.toLowerCase();
          if (key === 'f') {
            event.preventDefault();
            openFindRef.current?.();
            return true;
          }
          if (key !== 's') return false;
          const save = onSaveRef.current;
          if (!save) return false;
          event.preventDefault();
          save();
          return true;
        },
      },
    }));
    // 文件粘贴/拖拽 → 走 nx-kv 附件链路。必须挂**视图直接 props**（editorViewOptionsCtx）：
    // crepe 自带 image-block 也处理 paste，会把文件变成 blob: URL 直接插进正文；
    // prosemirror-view 的 someProp 先查直接 props 再查插件 props，挂在插件上抢不到。
    crepe.editor.config((ctx) => {
      ctx.update(editorViewOptionsCtx, (prev) => ({
        ...prev,
        handlePaste: (_view, event) => {
          const files = Array.from(event.clipboardData?.files ?? []);
          if (!files.length || !onFilesRef.current) return false;
          onFilesRef.current(files, { mode: 'paste', insertAt: null });
          return true;
        },
        handleDrop: (_view, event) => {
          const files = Array.from(event.dataTransfer?.files ?? []);
          if (!files.length || !onFilesRef.current) return false;
          onFilesRef.current(files, { mode: 'drop', insertAt: null });
          return true;
        },
      }));
    });
    // nx-kv 专有语法扩展：==高亮==
    crepe.editor.use(remarkHighlight).use(highlightSchema).use(highlightInputRule);
    // 选区 → nx-kv SelMenu（crepe 自带工具栏已关）：坐标/markdown 口径照旧栈 selectionInfo，
    // markdown 是「块 textContent 用空行拼」而非真序列化，blockIds 在 crepe 里没有（置空）
    const emitter = createSelEmitter(
      (view) => {
        const { from, to } = view.state.selection;
        if (from === to) return null;
        const text = view.state.doc.textBetween(from, to, '\n');
        if (!text.trim()) return null;
        const parts: string[] = [];
        view.state.doc.forEach((node, offset) => {
          if (offset + node.nodeSize <= from || offset >= to) return;
          parts.push(node.textContent);
        });
        const start = view.coordsAtPos(from);
        const end = view.coordsAtPos(to);
        return {
          text, from, to, blockIds: [], markdown: parts.join('\n\n'),
          x: (start.left + end.right) / 2, y: end.bottom + 8,
        };
      },
      { view: viewRef, selection: selRef, onTextSel: onTextSelRef, onClose: onCloseSelMenuRef } as unknown as Parameters<typeof createSelEmitter>[1],
    );
    emitterRef.current = emitter;
    const selPlugin = $prose(() => new Plugin({
      view: (view) => {
        viewRef.current = view;
        return {
          update: () => { emitter.schedule(); syncImgToolRef.current(); },
          destroy: () => { emitter.cancel(); if (viewRef.current === view) viewRef.current = null; },
        };
      },
    }));
    const anchors = $prose(() => anchorPlugin((node) => blockTextRef.current(node), (cid) => onAnchorClickRef.current?.(cid)));
    const findPl = $prose(() => findPlugin());
    const attach = $prose(() => attachTriggerPlugin(attachOpenRef, attachLastKeyRef));
    // 视图创建前 patch 链接序列化（nxkv 内链的 href 不能被 sanitize 洗掉）
    const linkHref = $prose((ctx) => { keepNxkvHref(ctx.get(schemaCtx)); return new Plugin({}); });
    crepe.editor.use(savePlugin).use(selPlugin).use(anchors).use(findPl).use(attach).use(linkHref).use(trailing);
    crepe.on((api) => {
      // listener 插件自带 200ms debounce；md 相同不回写（外部刷新不发 echo）。
      // lastMdRef 与同步比对同形（归一化），onBody 仍发序列化原文
      api.markdownUpdated((_ctx, md, prev) => {
        lastMdRef.current = stripTitle(md);
        if (md !== prev) onBodyRef.current?.(md, 'op');
      });
    });
    const settled = crepe.create().catch(() => undefined);
    readyRef.current = settled;
    settled.then(() => { if (!host.isConnected) void crepe.destroy(); });
    // 块源文本口径：单节点包成 doc 再序列化（服务端块索引就是按这份源文本算的）
    settled.then(() => {
      try {
        crepe.editor.action((ctx) => {
          const ser = ctx.get(serializerCtx);
          const schema = ctx.get(schemaCtx);
          blockTextRef.current = (node: PmNode) => {
            try { return ser(schema.topNodeType.create(null, node)); } catch { return node.textContent; }
          };
        });
      } catch { /* 未就绪：保持 textContent 兜底 */ }
    });

    // ── 图片工具胶囊条：选中 image_block 时挂到图片下方（预览 / 放大 / 缩小 / 1:1）。
    // 选中态用 crepe 自己的 .milkdown-image-block.selected（不走 PM NodeSelection）；
    // 缩放走 crepe 原生 ratio 属性（序列化成 ![alt|0.6]，字节不动）；双击图片开灯箱
    const tool = document.createElement('div');
    tool.className = 'mdw-imgtool';
    tool.hidden = true;
    host.appendChild(tool);
    imgToolRef.current = tool;
    const mkBtn = (label: string, title: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mdw-imgtool-btn';
      b.textContent = label;
      b.title = title;
      return b;
    };
    const selectedImg = () => {
      const view = viewRef.current;
      if (!view) return null;
      const wrap = host.querySelector('.milkdown-image-block.selected');
      const img = wrap?.querySelector('img');
      if (!wrap || !img) return null;
      // doc 里按 nodeDOM 找到该块的位置（ratio 落在节点 attrs 上）；普通循环，
      // 回调赋值给 let 会被 TS 收窄成 never
      let pos = -1;
      let hitNode: PmNode | null = null;
      let off = 0;
      for (const child of view.state.doc.content.content) {
        if (view.nodeDOM(off) === wrap) { pos = off; hitNode = child; break; }
        off += child.nodeSize;
      }
      return pos >= 0 && hitNode ? { pos, node: hitNode, img } : null;
    };
    const clampRatio = (r: number) => Math.min(1, Math.max(0.2, Math.round(r * 10) / 10));
    const zoom = (d: number) => (e: Event) => {
      e.preventDefault();
      const c = selectedImg();
      if (!c) return;
      const r = clampRatio(Number(c.node.attrs.ratio ?? 1) + d);
      viewRef.current?.dispatch(viewRef.current.state.tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, ratio: r }));
    };
    const btnPreview = mkBtn('预览', '预览大图');
    const btnIn = mkBtn('+', '放大');
    const btnOut = mkBtn('－', '缩小');
    const btnReset = mkBtn('1:1', '恢复原始大小');
    btnIn.addEventListener('pointerdown', zoom(0.1));
    btnOut.addEventListener('pointerdown', zoom(-0.1));
    btnReset.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const c = selectedImg();
      if (!c) return;
      viewRef.current?.dispatch(viewRef.current.state.tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, ratio: 1 }));
    });
    btnPreview.addEventListener('pointerdown', (e) => e.preventDefault());
    btnPreview.addEventListener('click', () => {
      const c = selectedImg();
      const src = c?.img.getAttribute('src') || '';
      if (!src) return;
      if (!openAttachmentPreview({ src, kind: 'img', label: c?.img.getAttribute('alt') || '' })) {
        window.open(src, '_blank', 'noreferrer');
      }
    });
    tool.append(btnPreview, btnIn, btnOut, btnReset);
    const syncImgTool = () => {
      const c = selectedImg();
      if (!c) { tool.hidden = true; return; }
      const r = c.img.getBoundingClientRect();
      if (!r.width) { tool.hidden = true; return; }
      tool.hidden = false;
      tool.style.left = `${Math.round(r.left)}px`;
      tool.style.top = `${Math.round(r.bottom + 8)}px`;
    };
    syncImgToolRef.current = syncImgTool;
    // PM 事务不兜全部场景：初始选区已落在图上（正文以图开头）或重复点同一张图时，
    // 点击不产生新事务，selectNode 只改 class 不发 update——pointer 后兜底刷一次
    const onPointer = () => setTimeout(syncImgTool, 0);
    host.addEventListener('pointerdown', onPointer, true);
    // 滚动时 PM 不发事务，胶囊会漂——捕获滚容器的滚动跟着重定位
    const onScroll = () => syncImgTool();
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    const onDbl = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest) return;
      // crepe 的 image-wrapper 盖在 img 上吃 pointer 事件：点中 wrapper 时向内找 img
      const img = t.closest('img') ?? t.closest('.image-wrapper')?.querySelector('img') ?? null;
      if (!img || !host.contains(img)) return;
      const src = img.getAttribute('src') || '';
      if (!src) return;
      e.preventDefault();
      if (!openAttachmentPreview({ src, kind: 'img', label: img.getAttribute('alt') || '' })) {
        window.open(src, '_blank', 'noreferrer');
      }
    };
    host.addEventListener('dblclick', onDbl);

    return () => {
      host.remove();
      emitter.cancel();
      emitterRef.current = null;
      if (crepeRef.current === crepe) crepeRef.current = null;
      imgToolRef.current = null;
      syncImgToolRef.current = () => {};
      host.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('scroll', onScroll, { capture: true } as EventListenerOptions);
      host.removeEventListener('dblclick', onDbl);
      settled.then(() => { void crepe.destroy(); });
    };
  }, [docKey]);

  // 外部正文同步：附件粘贴/拖拽、外部刷新都直接改 body prop——不同步的话片段在编辑器里
  // 看不见，用户再打字会被 crepe 下一次 emit 覆盖掉（丢数据）。
  // body 含标题行（标题框管），比对与回灌都先剥掉：纯标题改动不打扰编辑器。
  useEffect(() => {
    const next = stripTitle(body);
    if (next === lastMdRef.current) return;
    const run = () => {
      const crepe = crepeRef.current;
      if (!crepe || next === lastMdRef.current) return;
      try {
        crepe.editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const doc = ctx.get(parserCtx)(next);
          if (doc) view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content));
        });
        lastMdRef.current = next;
      } catch { /* create 未完成：ready 后重试 */ }
    };
    run();
    void readyRef.current?.then(run);
  }, [body]);

  // 评论锚：标记/索引变了就推给插件（meta 事务不改正文，只触发装饰重算）
  useEffect(() => {
    const push = () => {
      const crepe = crepeRef.current;
      if (!crepe) return;
      try {
        crepe.editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          view.dispatch(view.state.tr.setMeta(anchorKey, { marks: anchorMarks ?? [], savedIndex: savedIndex ?? [] }));
        });
      } catch { /* 未就绪 */ }
    };
    push();
    void readyRef.current?.then(push);
  }, [anchorMarks, savedIndex]);

  // editorApi：外部（工具栏/动作）驱动编辑器的口子，按旧栈同名方法对齐
  useEffect(() => {
    const ref = editorApiRef;
    if (!ref) return undefined;
    const withView = (fn: (view: EditorView) => void) => {
      const crepe = crepeRef.current;
      if (!crepe) return;
      try { crepe.editor.action((ctx) => fn(ctx.get(editorViewCtx))); } catch { /* 未就绪/已销毁 */ }
    };
    const api: EditorApi = {
      focus: () => withView((view) => view.focus()),
      openFind: () => openFindRef.current?.(),
      format: (op) => withView((view) => {
        const mark = MARK_ALIASES[op]?.map((n) => view.state.schema.marks[n]).find(Boolean);
        if (mark) toggleMark(mark)(view.state, view.dispatch);
      }),
      copySelection: () => {
        let out = '';
        withView((view) => {
          const { from, to } = view.state.selection;
          if (from !== to) out = view.state.doc.textBetween(from, to, '\n');
        });
        return out;
      },
      flashBlock: (blockId) => withView((view) => {
        const el = anchorNodeDom(view, String(blockId));
        if (!el) return;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add('is-anchor-hit');
        window.setTimeout(() => el.classList.remove('is-anchor-hit'), 1800);
      }),
      deleteSelection: () => {
        let ok = false;
        withView((view) => {
          if (view.state.selection.empty) return;
          view.dispatch(view.state.tr.deleteSelection());
          ok = true;
        });
        return ok;
      },
    };
    ref.current = api;
    return () => { if (ref.current === api) ref.current = null; };
  }, [editorApiRef, docKey]);

  const focusBody = () => {
    const crepe = crepeRef.current;
    if (!crepe) return;
    try { crepe.editor.action((ctx) => ctx.get(editorViewCtx).focus()); } catch { /* 未就绪 */ }
  };

  // 布局壳沿用旧栈（.mdw-lp = flex 填充 + 滚动容器 + 纸色底；.mdw-lp-sheet = 限宽居中）：
  // 页面外壳按这个结构排 dock/状态条，编辑器不带壳会把布局撑爆（dock 重复、无法滚动）
  return (
    <div className="mdw-lp">
      <div className="mdw-lp-sheet">
        {find.open && (
          <EditorFindBar
            query={find.query}
            setQuery={find.setQuery}
            index={find.index}
            total={find.total}
            onNext={find.next}
            onPrev={find.prev}
            onClose={find.close}
            inputRef={find.inputRef}
          />
        )}
        {!hideTitle && (
          <TitleArea className="mdw-lp-title" value={title} onTitle={onTitle} onEnter={focusBody} />
        )}
        <div className="mdw-crepe" ref={rootRef} />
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
      </div>
    </div>
  );
}
