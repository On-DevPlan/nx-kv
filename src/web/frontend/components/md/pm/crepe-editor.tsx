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
import { anchorKey, anchorNodeDom, anchorPlugin, flashAnchorBlock } from './crepe-ext/anchor.js';
import type { AnchorMark, BlockText } from './crepe-ext/anchor.js';
import { quoteAnchorPlugin } from './crepe-ext/quote-anchor.js';
import type { BlockIndexRow } from '../../../../../shared/blocks/index.js';
import type { BlockAnchor } from '../../../../../shared/blocks/index.js';
import { reconcileBlocks } from '../../../../../shared/blocks/index.js';
import { createSelEmitter } from '../editor/sel-emit.js';
import type { SelEmitter } from '../editor/sel-emit.js';
import { highlightInputRule, highlightSchema, remarkHighlight } from './crepe-ext/highlight.js';
import { addCalloutMenu, calloutPlugin, fixCalloutMarkerEscape } from './crepe-ext/callout.js';
import { remarkMathGuard } from './crepe-ext/math-guard.js';
import { findPlugin } from './crepe-ext/find.js';
import { useCrepeFind } from './crepe-ext/use-find.js';
import { attachTriggerPlugin, insertEmbed } from './crepe-ext/attach-trigger.js';
import type { AttachTriggerPos } from './crepe-ext/attach-trigger.js';
import { keepNxkvHref } from './crepe-ext/link-href.js';
import { stripPastedBr } from './crepe-ext/br-paste.js';
import AttachPicker, { useAttachPicker } from '../attachments/attach-picker.jsx';
import type { AttachHost } from '../attachments/attach-picker.jsx';
import type { Attachment } from '../attachments/attach-common.js';
import { openAttachmentPreview } from '../../../modules/md/lightbox.js';
import { activeBinding, isKeyCapture, matchesBinding } from '../../../modules/keymap.js';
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

// 比对/emit 的归一化口径：stripTitle + 提示框标记还原（序列化会把段落里的 `[` 转义成 `\[`，
// 见 callout.ts fixCalloutMarkerEscape；两侧同形才不会回声重灌）
const norm = (src: string): string => fixCalloutMarkerEscape(stripTitle(src));

// crepe 浮层菜单的 body 级宿主（#342）：带 .milkdown 类承接主题作用域（菜单整棵样式与
// --crepe-* 变量都挂在 .milkdown 下，裸搬 body 会掉样式）。不搬出编辑区的后果：absolute
// 菜单被 .mdw-lp 滚动容器 overflow 裁剪——任务页探出编辑区即被 dock 切掉、composer 里裁半截。
// 斜杠菜单走 BlockEdit 的 slashMenu.root 官方配置进这里；链接浮层上游无配置口，
// 由挂载 effect 的 MutationObserver 挪入。多编辑器实例（任务/旁路/composer）共享一个宿主。
let floatHost: HTMLElement | null = null;
function ensureFloatHost(): HTMLElement {
  if (!floatHost?.isConnected) {
    floatHost = document.createElement('div');
    floatHost.className = 'mdw-float-host milkdown';
    document.body.appendChild(floatHost);
  }
  return floatHost;
}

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
  /** 点正文里的「> 锚定：」引用块（评论的引用原文） */
  onQuoteClick?: (() => void) | null;
  attachments?: Attachment[];
  attachHost?: AttachHost | null;
  /** 点正文里的 nxkv://task|ref 链接：交给页面跳转（编辑器不认协议） */
  onOpenMention?: ((href: string) => void) | null;
}

export default function CrepeEditor({
  body, docKey = '', onBody, hideTitle = false, title = '', onTitle, onFiles, onSave, editorApiRef,
  onTextSel, onCloseSelMenu, anchorMarks, savedIndex, onAnchorClick, onQuoteClick, attachments = [], attachHost = null, onOpenMention = null,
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
  const onOpenMentionRef = useRef(onOpenMention);
  onOpenMentionRef.current = onOpenMention;
  const viewRef = useRef<EditorView | null>(null);
  const selRef = useRef<SelectionInfo | null>(null);
  const emitterRef = useRef<SelEmitter | null>(null);
  const onAnchorClickRef = useRef(onAnchorClick);
  onAnchorClickRef.current = onAnchorClick;
  const onQuoteClickRef = useRef(onQuoteClick);
  onQuoteClickRef.current = onQuoteClick;
  // 采集锚时要用**最新的**服务端块索引：editorApi 的 effect 只随 docKey 重建，
  // 直接闭包捕获 props 会拿到首帧那份（编辑后块 ID 就错了）
  const savedIndexRef = useRef<BlockIndexRow[]>(savedIndex ?? []);
  savedIndexRef.current = savedIndex ?? [];
  const blockTextRef = useRef<BlockText>((node) => node.textContent);
  // crepe 当前正文（自身 emit 的最新值，**归一化形态**）：外部 body 变化靠它判重，避免回声同步。
  // 两侧必须同形（同走 stripTitle），且**任何一侧都不许单独洗 br 行**（#338 回退根因）：
  // milkdown 7.23 起空段落 ⇄ `<br />` 占位行原生稳定往返（remark-preserve-empty-line，
  // 序列化空段落 = `<br />` 行、解析时折回空段落）。#331 曾只在比对侧 collapseBrLines——
  // 用户敲出的空段被 emit 成占位行后，比对侧洗掉它 → 误判外部变更 → replaceWith 回灌，
  // 新敲的空段被吞、光标弹回（列表/文字多换行即回退）。读入侧也不洗：占位行折回空段是
  // 原生行为，聊天带来的存量 `<br />` 行正好还原成用户想要的空行。
  const lastMdRef = useRef(norm(body));
  const readyRef = useRef<Promise<unknown> | null>(null);
  const openFindRef = useRef<(() => void) | null>(null);
  const attachOpenRef = useRef<((pos: AttachTriggerPos) => void) | null>(null);
  const attachLastKeyRef = useRef('');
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
        // 斜杠菜单 portal 到 body 级宿主：root 是 crepe→SlashProvider 的透传口（#342）；
        // buildMenu 在默认分组后追加提示框插入组（> [!NOTE]，见 crepe-ext/callout.ts）。
        // 分组名/条目名改中文：默认英文与面板其余中文界面混排（#266）
        [Crepe.Feature.BlockEdit]: {
          slashMenu: { root: ensureFloatHost() },
          buildMenu: addCalloutMenu,
          textGroup: {
            label: '文本',
            text: { label: '正文' },
            h1: { label: '标题 1' }, h2: { label: '标题 2' }, h3: { label: '标题 3' },
            h4: { label: '标题 4' }, h5: { label: '标题 5' }, h6: { label: '标题 6' },
            quote: { label: '引用' }, divider: { label: '分隔线' },
          },
          listGroup: {
            label: '列表',
            bulletList: { label: '无序列表' }, orderedList: { label: '有序列表' }, taskList: { label: '任务列表' },
          },
          advancedGroup: {
            label: '高级',
            image: { label: '图片' }, codeBlock: { label: '代码块' }, table: { label: '表格' }, math: { label: '公式' },
          },
        },
        // 附件图：正文里 src 是裸 fileId（nx-kv 约定），展示层映射成取文件接口，
        // attrs.src 仍是 fileId——序列化字节不动
        [Crepe.Feature.ImageBlock]: {
          proxyDomURL: (url) => (looksLikeFileId(url) ? `/api/file/content/${url}` : url),
        },
      },
    });
    crepeRef.current = crepe;
    // 保存 / 查找键位走 keymap（默认 Mod-s / Mod-f）：与旧栈一致由编辑器吃掉，
    // preventDefault 后全局 save-shortcut 不再重复触发。
    const savePlugin = $prose(() => new Plugin({
      props: {
        handleKeyDown: (_view, event) => {
          if (isKeyCapture()) return false;
          if (matchesBinding(event, activeBinding('editor.find'))) {
            event.preventDefault();
            openFindRef.current?.();
            return true;
          }
          if (!matchesBinding(event, activeBinding('panel.save'))) return false;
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
        // #331：聊天纯文本里的「<br /> 行」段落 → 真空段（否则序列化原样吐回，空行永久是 <br />）
        transformPasted: (slice) => stripPastedBr(slice),
      }));
    });
    // nx-kv 专有语法扩展：==高亮==；行内公式护栏（孤立 $ 误配成公式时
    // KaTeX 会把 ParseError 渲染进正文，须退回文本——跑在 crepe 自带
    // remark-math 之后，本文件的 use 顺序天然满足）；提示框（> [!NOTE]，纯装饰不进 schema）
    crepe.editor.use(remarkHighlight).use(highlightSchema).use(highlightInputRule).use(remarkMathGuard).use(calloutPlugin);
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
          update: () => { emitter.schedule(); },
          destroy: () => { emitter.cancel(); if (viewRef.current === view) viewRef.current = null; },
        };
      },
    }));
    const anchors = $prose(() => anchorPlugin((node) => blockTextRef.current(node), (cid) => onAnchorClickRef.current?.(cid)));
    // 评论的「> 锚定：」引用块可点（打开引用原文子面板）
    const quoteAnchors = $prose(() => quoteAnchorPlugin(() => onQuoteClickRef.current?.()));
    const findPl = $prose(() => findPlugin());
    const attach = $prose(() => attachTriggerPlugin(attachOpenRef, attachLastKeyRef));
    // 视图创建前 patch 链接序列化（nxkv 内链的 href 不能被 sanitize 洗掉）
    const linkHref = $prose((ctx) => { keepNxkvHref(ctx.get(schemaCtx)); return new Plugin({}); });
    crepe.editor.use(savePlugin).use(selPlugin).use(anchors).use(quoteAnchors).use(findPl).use(attach).use(linkHref).use(trailing);
    crepe.on((api) => {
      // listener 插件自带 200ms debounce；md 相同不回写（外部刷新不发 echo）。
      // lastMdRef 与同步比对同形（归一化 = norm），onBody 发序列化原文（仅还原提示框标记的转义）
      api.markdownUpdated((_ctx, md, prev) => {
        lastMdRef.current = norm(md);
        if (md !== prev) onBodyRef.current?.(fixCalloutMarkerEscape(md), 'op');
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

    // ── 双击图片开灯箱（全屏预览）。编辑态不放工具胶囊条——缩放/1:1 只在预览态有
    //（lightbox 里的胶囊）；文档内图片大小走 crepe 原生 resize 拖拽（改 ratio，序列化 ![alt|0.6]）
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

    // 正文里的 nxkv:// 引用（@ 插入的任务 / 文档 / 仓库）：点击 = 跳转，而不是让浏览器
    // 处理不认识的协议。捕获阶段先于 ProseMirror 的点击逻辑。
    const onMentionClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      const a = t?.closest?.('a[data-nxkv], a[href]');
      if (!a || !host.contains(a)) return;
      const href = a.getAttribute('href') || a.getAttribute('data-nxkv') || '';
      if (!/^nxkv:\/\/(?:task|ref|repo)\//i.test(href)) return;
      e.preventDefault();
      e.stopPropagation();
      onOpenMentionRef.current?.(href);
    };
    host.addEventListener('click', onMentionClick, true);

    // 行首手柄（+ / 拖拽点）只在鼠标**在编辑区或手柄上**时可见。上游 BlockProvider 只
    // 在 pointermove 命中块时 show，鼠标移出编辑区时不会主动 hide——手柄会一直挂在页面上
    // （#252：鼠标移出去后按钮还留着）。
    // 手柄浮在编辑区左侧、中间隔着 getOffset 的 16px 空隙：判「离开」必须把两者连同空隙
    // 连成一条走廊。否则从正文划向手柄时，指针一进空隙就被判离开、手柄淡出且 pointer-events
    // 变 none——两个按钮根本点不到（#266）。
    const onPointerMove = (e: PointerEvent) => {
      const handle = host.querySelector<HTMLElement>('.milkdown-block-handle');
      if (!handle || handle.dataset.show !== 'true') return;
      const hr = host.getBoundingClientRect();
      const br = handle.getBoundingClientRect();
      const pad = 4;
      const inRect = (r: DOMRect) =>
        e.clientX >= r.left - pad && e.clientX <= r.right + pad && e.clientY >= r.top - pad && e.clientY <= r.bottom + pad;
      const inBridge = e.clientX >= br.right - pad && e.clientX <= hr.left + pad
        && e.clientY >= br.top - pad && e.clientY <= br.bottom + pad;
      if (inRect(hr) || inRect(br) || inBridge) return;
      handle.dataset.show = 'false';
    };
    const onPointerLeave = (e: PointerEvent) => {
      // pointerleave 不冒泡但捕获阶段会逐层派发：从编辑区划到手柄（或划出编辑区）时，
      // host 上也会冒出一条 pointerleave。只有真正离开窗口（relatedTarget 为空）才算离开，
      // 其余交给上面的 pointermove 走廊守卫判定（#266）
      if (e.relatedTarget) return;
      const handle = host.querySelector<HTMLElement>('.milkdown-block-handle');
      if (handle) handle.dataset.show = 'false';
    };
    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerleave', onPointerLeave, true);

    // 链接浮层（悬停预览 / 编辑框）上游没有 root 配置口：出现即挪进浮层宿主（#342，同上）
    const floatMo = new MutationObserver(() => {
      const dest = ensureFloatHost();
      for (const sel of ['.milkdown-link-preview', '.milkdown-link-edit']) {
        host.querySelectorAll(sel).forEach((el) => dest.appendChild(el));
      }
    });
    floatMo.observe(host, { childList: true, subtree: true });

    return () => {
      host.remove();
      emitter.cancel();
      emitterRef.current = null;
      if (crepeRef.current === crepe) crepeRef.current = null;
      host.removeEventListener('dblclick', onDbl);
      host.removeEventListener('click', onMentionClick, true);
      document.removeEventListener('pointermove', onPointerMove, true);
      document.removeEventListener('pointerleave', onPointerLeave, true);
      floatMo.disconnect();
      settled.then(() => { void crepe.destroy(); });
    };
  }, [docKey]);

  // 外部正文同步：附件粘贴/拖拽、外部刷新都直接改 body prop——不同步的话片段在编辑器里
  // 看不见，用户再打字会被 crepe 下一次 emit 覆盖掉（丢数据）。
  // body 含标题行（标题框管），比对与回灌都先剥掉：纯标题改动不打扰编辑器。
  // 比对只走 norm，与 lastMdRef 同形；空段落 ⇄ <br /> 占位行交给 milkdown 原生往返
  //（不许单侧洗 br，见 lastMdRef 注释）。
  useEffect(() => {
    const next = norm(body);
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
      flashBlock: (blockId) => {
        let ok = false;
        withView((view) => {
          const el = anchorNodeDom(view, String(blockId));
          if (!el) return;
          el.scrollIntoView({ block: 'center', behavior: 'smooth' });
          // 高亮走装饰（见 flashAnchorBlock）：手加 class 会被 PM 重绘抹掉
          ok = flashAnchorBlock(view, String(blockId));
        });
        return ok;
      },
      /**
       * 选区 → 锚：块身份取编辑器当前文档（与服务端同一套 reconcile），不再靠引文
       * indexOf 猜块——跨段划选搜不到，锚就是这么丢的。跨块时锚到首块的一段。
       */
      selectionAnchor: () => {
        let anchor: BlockAnchor | null = null;
        withView((view) => {
          const { from, to } = view.state.selection;
          if (from === to) return;
          const doc = view.state.doc;
          const blockTexts: string[] = [];
          doc.forEach((node) => blockTexts.push(blockTextRef.current(node)));
          const ids = reconcileBlocks(savedIndexRef.current, blockTexts).map((r) => r.blockId);
          let idx = -1;
          let nodeStart = 0;
          doc.forEach((node, offset, i) => {
            if (idx >= 0) return;
            if (from >= offset && from <= offset + node.nodeSize) {
              idx = i;
              nodeStart = offset;
            }
          });
          if (idx < 0 || !ids[idx]) return;
          const block = String(blockTexts[idx] ?? '');
          // 块内那截选区：跨块时只取落点所在块的一段（渲染文本口径，与正文同源）
          const inBlock = doc.textBetween(from, Math.min(to, nodeStart + doc.child(idx).nodeSize), '\n');
          const exact = inBlock.trim();
          if (!exact) return;
          const at = block.indexOf(exact);
          anchor = {
            v: 1,
            blockId: ids[idx]!,
            ...(at >= 0 ? { range: { start: at, end: at + exact.length } } : {}),
            quote: {
              exact,
              ...(at >= 0
                ? { prefix: block.slice(Math.max(0, at - 32), at), suffix: block.slice(at + exact.length, at + exact.length + 32) }
                : {}),
            },
          };
        });
        return anchor;
      },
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
      <div className="mdw-lp-sheet is-edit">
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
            taskSearchActive={picker.taskSearchActive}
            taskTotal={picker.taskTotal}
            taskLoading={picker.taskLoading}
          />
        )}
      </div>
    </div>
  );
}
