// M6：crepe 整包宿主 + nx-kv 对接桥。挂载开关 ?ed=crepe（hash 参数），全量翻转属 E5。
// 已接：body/onBody 回路、外部正文同步、附件图 proxyDomURL、Mod-s 保存、文件粘贴/拖拽、editorApi、独立标题。
// 未接（E3 续）：附件 slash 插入、nxkv:// 点击分派、Mod-f 查找、懒加载。
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { Crepe } from '@milkdown/crepe';
// frame=变量表，common=全部组件样式（toolbar/CodeMirror/slash/图片块…）——缺一不可
import '@milkdown/crepe/theme/frame.css';
import '@milkdown/crepe/theme/frame-dark.css';
import '@milkdown/crepe/theme/common/style.css';
import { editorViewCtx, editorViewOptionsCtx, parserCtx, schemaCtx, serializerCtx } from '@milkdown/kit/core';
import { $prose } from '@milkdown/kit/utils';
import { Plugin } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { toggleMark } from '@milkdown/prose/commands';
import { looksLikeFileId } from '../../../../../shared/attach.js';
import TitleArea from '../editor/title-area.js';
import type { EditorApi, FileDropCtx, SelectionInfo } from '../editor/types.js';
import type { Node as PmNode } from '@milkdown/prose/model';
import { anchorKey, anchorNodeDom, anchorPlugin } from './crepe-ext/anchor.js';
import type { AnchorMark, BlockText } from './crepe-ext/anchor.js';
import type { BlockIndexRow } from '../../../../../shared/blocks/index.js';
import { createSelEmitter } from '../editor/sel-emit.js';
import type { SelEmitter } from '../editor/sel-emit.js';
import { highlightInputRule, highlightSchema, remarkHighlight } from './crepe-ext/highlight.js';

/** 面板 URL hash 带 ?ed=crepe 时编辑态走 crepe（任务页与文档页共用宿主开关）。 */
export function crepeEdActive(): boolean {
  return /(?:^|[?&])ed=crepe(?:&|$)/.test(window.location.hash.split('?')[1] || '');
}

// crepe 的 mark 名与旧栈不同（em / code_inline），按候选顺序取第一个存在的
const MARK_ALIASES: Record<string, string[]> = {
  bold: ['strong'],
  italic: ['em', 'emphasis'],
  strike: ['strike', 'strikethrough'],
  code: ['code_inline', 'code'],
};

interface CrepeEditorProps {
  body: string;
  docKey?: string;
  onBody?: (b: string, kind?: string) => void;
  /** 标题是独立字段（文档页）→ 在 crepe 之上渲染标题区；任务页标题在正文首行、composer 无标题 */
  separateTitle?: boolean;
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
}

export default function CrepeEditor({
  body, docKey = '', onBody, separateTitle = false, title = '', onTitle, onFiles, onSave, editorApiRef,
  onTextSel, onCloseSelMenu, anchorMarks, savedIndex, onAnchorClick,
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
  const lastMdRef = useRef(body);
  const readyRef = useRef<Promise<unknown> | null>(null);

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
      defaultValue: bodyRef.current,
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
    // Mod-s：与旧栈一致由编辑器吃掉（preventDefault 后全局 save-shortcut 不再重复触发）
    const savePlugin = $prose(() => new Plugin({
      props: {
        handleKeyDown: (_view, event) => {
          if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 's') return false;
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
          update: () => emitter.schedule(),
          destroy: () => { emitter.cancel(); if (viewRef.current === view) viewRef.current = null; },
        };
      },
    }));
    const anchors = $prose(() => anchorPlugin((node) => blockTextRef.current(node), (cid) => onAnchorClickRef.current?.(cid)));
    crepe.editor.use(savePlugin).use(selPlugin).use(anchors);
    crepe.on((api) => {
      // listener 插件自带 200ms debounce；md 相同不回写（外部刷新不发 echo）
      api.markdownUpdated((_ctx, md, prev) => {
        lastMdRef.current = md;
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
    return () => {
      host.remove();
      emitter.cancel();
      emitterRef.current = null;
      if (crepeRef.current === crepe) crepeRef.current = null;
      settled.then(() => { void crepe.destroy(); });
    };
  }, [docKey]);

  // 外部正文同步：附件粘贴/拖拽、外部刷新都直接改 body prop——不同步的话片段在编辑器里
  // 看不见，用户再打字会被 crepe 下一次 emit 覆盖掉（丢数据）。
  useEffect(() => {
    if (body === lastMdRef.current) return;
    const run = () => {
      const crepe = crepeRef.current;
      if (!crepe || body === lastMdRef.current) return;
      try {
        crepe.editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const doc = ctx.get(parserCtx)(body);
          if (doc) view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content));
        });
        lastMdRef.current = body;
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

  return (
    <div className="mdw-crepe">
      {separateTitle && (
        <TitleArea className="mdw-lp-title" value={title} onTitle={onTitle} onEnter={focusBody} />
      )}
      <div ref={rootRef} />
    </div>
  );
}
