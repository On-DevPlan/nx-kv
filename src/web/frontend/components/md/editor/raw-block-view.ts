import type { EditorView, NodeView } from 'prosemirror-view';
import type { Node as PmNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import { renderMarkdownHtml } from '../../../modules/md/md-render.js';
import { splitMdBlocks } from '../../../modules/md/md-blocks.js';
import { blocksToPmDoc } from '../../../modules/md/pm/adapter.js';
import { toggleNthTodo } from '../../../modules/md/md-edit-ops.js';
import { openAttachmentPreview } from '../../../modules/md/lightbox.js';
import { registerRawView } from './raw-view-registry.js';
import type { Attachment } from '../attachments/attach-common.js';

interface RawBlockViewCtor {
  new(node: PmNode, view: EditorView, getPos: () => number | undefined): NodeView;
}

// NodeView 构造器跑在 PM 事务任务里，此处 focus() 会被 PM 的焦点恢复覆盖；
// 延迟 timer 又可能排在用户已派发的按键事件之后（首字符丢失）。挂起给插件 view
// 的 update()——它在 updateStateInner 末尾同步执行（PM 焦点恢复之后），零竞态。
let pendingRawFocus: HTMLElement | null = null;

export function takePendingRawFocus(): HTMLElement | null {
  const el = pendingRawFocus;
  pendingRawFocus = null;
  return el;
}

// 同收尾机制的第二通道：构造器里不能 dispatch 嵌套事务（嵌套 updateState 会重建
// NodeView → 构造器重入 → 无限递归），挂到插件 view.update（外层事务收尾）再执行。
let pendingRawSettle: (() => void) | null = null;

export function takePendingRawSettle(): (() => void) | null {
  const fn = pendingRawSettle;
  pendingRawSettle = null;
  return fn;
}

/**
 * 原子兜底块（代码块/表格/公式/图片/分隔线等）的 NodeView：渲染态 contenteditable=false
 * 看渲染 HTML，双击/右键进源码态（contenteditable div）。M2 起列表/引用不再是本视图——
 * 它们是真节点（list.ts + list-item-view.ts），由 PM 原生编辑。
 */
export function createRawBlockView(getAttachments: () => Attachment[]): RawBlockViewCtor {
  return class RawBlockView implements NodeView {
    dom: HTMLDivElement;
    private node: PmNode;
    private view: EditorView;
    private getPos: () => number | undefined;
    private attachmentsOf: () => Attachment[];
    // 源码编辑态：contenteditable div（不用 textarea——底层统一 div，无原生边框/缩放柄）。
    private editing = false;
    private srcEl: HTMLDivElement | null = null;
    private composing = false;
    // 行首语法规则转块后 autoEdit=true：只消费一次，避免每次 update 重复进入编辑态
    private autoEditConsumed = false;
    // 源码态专用：PM 事务收尾会把焦点抢回 contentDOM，同步 focus() 必输；
    // 且首帧 blur 不武装退出（否则 PM 抢焦点瞬间 blur 会误触发 finish）。
    private blurArmed = false;
    private focusLatched = false;
    private finishing = false;
    // autoEdit 进入（行首语法转块）：Escape 走保存——此时块里只有语法前缀，
    // 用户刚键入的内容不在文档里，按「取消」会静默丢字；双击进入才允许取消。
    private fromAutoEdit = false;
    private unregister: () => void;

    constructor(node: PmNode, view: EditorView, getPos: () => number | undefined) {
      this.node = node;
      this.view = view;
      this.getPos = getPos;
      this.unregister = registerRawView(this);
      this.attachmentsOf = getAttachments;
      this.dom = document.createElement('div');
      this.dom.className = 'mdw-pm-raw';
      this.dom.addEventListener('dblclick', (event) => {
        const t = event.target;
        // 链接双击进浏览器跳转；其余（含图片）由下面分派
        if (!(t instanceof Element) || t.closest('a')) return;
        if (this.node.attrs.syntax === 'divider') return; // 分隔线无可编辑源码
        // 图片块：双击 = 看大图（源码入口让给右键菜单）——否则编辑态里预览永远不可达
        if (t.closest('.mdw-pm-raw-render img') && this.menu('preview')) {
          event.preventDefault();
          return;
        }
        this.fromAutoEdit = false;
        this.edit();
      });
      // 兜底块里渲染出的 markdown 可能带待办复选框（unknown 块走阅读态渲染链）：
      // 按出现顺序数第 n 个，回写整块原文（源码才是块的唯一事实）。
      this.dom.addEventListener('click', (event) => {
        const t = event.target;
        const cb = t instanceof Element ? t.closest('.mdw-cb') : null;
        if (!cb) return;
        event.preventDefault();
        const n = [...this.dom.querySelectorAll('.mdw-cb')].indexOf(cb);
        const next = toggleNthTodo(this.node.textContent, n);
        if (next) this.replace(next);
      });
      this.render();
      if (node.attrs.autoEdit && !this.autoEditConsumed) {
        this.autoEditConsumed = true;
        this.enterAutoEdit();
      }
    }

    private render() {
      const html = renderMarkdownHtml(this.node.textContent, this.attachmentsOf());
      this.dom.innerHTML = `<div class="mdw-pm-raw-render">${html}</div>`;
      this.dom.title = this.node.attrs.syntax === 'image' ? '双击看大图 · 右键编辑源码' : '双击编辑源码';
    }

    /** 附件表变化后的重渲染：编辑态/IME 中不动（会打掉焦点或行内结构）。 */
    refresh() {
      if (this.editing || this.composing) return;
      this.render();
    }

    blockId() { return String(this.node.attrs.id || ''); }

    /** 菜单入口：'source' 进源码态，'preview' 用渲染出的 img 开灯箱。 */
    menu(action: 'source' | 'preview') {
      if (action === 'preview') {
        const img = this.dom.querySelector('.mdw-pm-raw-render img') as HTMLImageElement | null;
        return img ? openAttachmentPreview({ src: img.getAttribute('src') || img.src, kind: 'img', label: img.alt || '' }) : false;
      }
      if (!this.view.editable || this.editing) return false;
      this.fromAutoEdit = false;
      this.edit();
      return true;
    }

    /** contenteditable div 取值：浏览器在回车时插 `<br>` 或 `<div>`，textContent 会把换行吃掉。 */
    private readEditable(el: HTMLElement): string {
      let out = '';
      const walk = (n: Node): void => {
        if (n.nodeType === Node.TEXT_NODE) { out += n.nodeValue ?? ''; return; }
        if (!(n instanceof HTMLElement)) return;
        if (n.tagName === 'BR') { out += '\n'; return; }
        const block = n.tagName === 'DIV' || n.tagName === 'P';
        if (block && out && !out.endsWith('\n')) out += '\n';
        n.childNodes.forEach(walk);
        if (block && !out.endsWith('\n')) out += '\n';
      };
      el.childNodes.forEach(walk);
      return out.replace(/ /g, ' ').replace(/\n$/, '');
    }

    /** 光标是否在块文本末尾（忽略末尾空白/ZWSP）：末尾回车要出块，行中回车才是块内加行。 */
    private caretAtEnd(): boolean {
      const el = this.srcEl;
      const sel = window.getSelection();
      if (!el || !sel || !sel.rangeCount) return false;
      const r = sel.getRangeAt(0);
      if (!r.collapsed) return false;
      const tail = r.cloneRange();
      tail.setStart(r.endContainer, r.endOffset);
      tail.setEnd(el, el.childNodes.length);
      return tail.toString().replace(/[​\s]/g, '') === '';
    }

    /** 写回块文本。「``` 之后」敲出来的行按块语义拆开：它们不属于这个块。 */
    private replace(text: string) {
      const pos = this.getPos();
      if (pos == null) return;
      const node = this.view.state.doc.nodeAt(pos);
      if (!node) return;
      const parts = splitMdBlocks(text);
      if (parts.length <= 1) {
        this.view.dispatch(this.view.state.tr.insertText(text, pos + 1, pos + node.nodeSize - 1));
        return;
      }
      const nodes: PmNode[] = [];
      blocksToPmDoc(parts, this.view.state.schema).forEach((n) => nodes.push(n));
      // 首块沿用原 id：评论锚与块身份不能因为一次源码编辑就换号
      const first = nodes[0]!;
      nodes[0] = first.type.create({ ...first.attrs, id: node.attrs.id }, first.content);
      this.view.dispatch(this.view.state.tr.replaceWith(pos, pos + node.nodeSize, nodes));
    }

    /** 退出编辑后光标放到块后的段落里（必要时补一个），避免继续输入打进块内。 */
    private caretAfterBlock() {
      const pos = this.getPos();
      if (pos == null) return;
      const cur = this.view.state.doc.nodeAt(pos);
      if (!cur) return;
      const end = pos + cur.nodeSize;
      const doc = this.view.state.doc;
      const next = end < doc.content.size ? doc.nodeAt(end) : null;
      let tr = this.view.state.tr;
      let caret = end + 1;
      if (!next || next.type.name !== 'paragraph') {
        tr = tr.insert(end, this.view.state.schema.nodes.paragraph!.create());
        caret = end + 1;
      }
      tr = tr.setSelection(TextSelection.create(tr.doc, caret));
      this.view.dispatch(tr);
    }

    /** autoEdit 收口：复杂块进源码 div。 */
    private enterAutoEdit() {
      // 分隔线无可编辑内容：渲染 <hr> 后光标直接落到块后段落，不开源码编辑；
      // caretAfterBlock 里的 dispatch 必须延迟到外层事务收尾（见 pendingRawSettle）
      if (this.node.attrs.syntax === 'divider') {
        pendingRawSettle = () => {
          this.caretAfterBlock();
          this.view.focus();
        };
        return;
      }
      this.fromAutoEdit = true;
      this.edit();
    }

    private edit() {
      if (this.editing || !this.view.editable) return;
      this.editing = true;
      this.dom.classList.add('is-editing');
      this.dom.innerHTML = '';
      const src = document.createElement('div');
      src.className = 'mdw-pm-raw-src';
      src.contentEditable = 'true';
      src.spellcheck = false;
      src.setAttribute('aria-label', '块源码');
      src.textContent = this.node.textContent;
      const finish = (save: boolean) => {
        if (!this.editing) return;
        this.finishing = true;
        const value = this.srcEl ? this.readEditable(this.srcEl) : this.node.textContent;
        this.editing = false;
        this.srcEl = null;
        this.dom.classList.remove('is-editing');
        this.render();
        if (save && value !== this.node.textContent) this.replace(value);
        this.caretAfterBlock();
        this.view.focus();
      };
      src.addEventListener('keydown', (event) => {
        this.focusLatched = true;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(this.fromAutoEdit);
          return;
        }
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          event.stopPropagation();
          finish(true);
          return;
        }
        // 末尾回车 = 出块：源码态也守「末行回车 -> 新段落」，否则新行继续算进代码块、
        // 落库后又被渲染成块内容（用户点到/敲到的仍是这个块）。行中回车才是块内加行。
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && this.caretAtEnd()) {
          event.preventDefault();
          event.stopPropagation();
          finish(true);
          return;
        }
        // 保存/查找是文档级快捷键，不能在这里 stopPropagation（否则到不了 PM 的 keymap）
        if ((event.ctrlKey || event.metaKey) && !event.altKey && /^[sf]$/i.test(event.key)) return;
        event.stopPropagation();
      });
      src.addEventListener('blur', () => {
        if (!this.blurArmed || this.finishing) return;
        if (!this.focusLatched) {
          // 击键前被 PM 抢焦点：抢回来，直到用户真正开始输入
          const cur = this.srcEl;
          if (!cur) return;
          setTimeout(() => {
            if (this.editing && this.srcEl === cur && !this.finishing) cur.focus();
          }, 0);
          return;
        }
        finish(true);
      });
      this.dom.append(src);
      this.srcEl = src;
      pendingRawFocus = src;
      this.blurArmed = true;
      // 兜底：双击进入（无事务）时插件 update 不会触发，timer 补聚焦；
      // 插件已消费 pending 时这里只做光标定位。
      setTimeout(() => {
        if (pendingRawFocus === src) pendingRawFocus = null;
        if (!this.editing || this.srcEl !== src || !this.blurArmed) return;
        if (document.activeElement !== src) src.focus();
        const r = document.createRange();
        r.selectNodeContents(src);
        r.collapse(false);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(r);
      }, 0);
    }

    update(node: PmNode) {
      if (node.type !== this.node.type) return false;
      const textChanged = node.textContent !== this.node.textContent;
      const syntaxChanged = node.attrs.syntax !== this.node.attrs.syntax;
      this.node = node;
      // 选区变化也会走 update：内容没变就别重写 innerHTML——换掉 img 会让紧接着的
      // 第二次 mousedown 落到空白 ProseMirror 上，双击图片永远进不了源码态。
      if (!this.editing && (textChanged || syntaxChanged)) this.render();
      if (node.attrs.autoEdit && !this.autoEditConsumed) {
        this.autoEditConsumed = true;
        this.enterAutoEdit();
      }
      return true;
    }

    // 只拦 NodeView 自己要处理的交互；其余交回 PM，让点击 rawBlock 能形成 NodeSelection
    // 并在相邻块定位光标（图片/表格等是 atom-like 渲染，PM 无法在内部放光标）。
    stopEvent(event: Event) {
      const t = event.target as Element | null;
      if (!t) return false;
      // 块内按键默认一律拦掉：此时 PM 的选区是陈旧的，删/移/加粗都会落到错误位置。
      // 但保存与查找是文档级动作、与选区无关，必须放给 PM——否则块内 Ctrl+S 静默失效。
      if (event.type === 'keydown') {
        const e = event as KeyboardEvent;
        return !((e.ctrlKey || e.metaKey) && !e.altKey && /^[sf]$/i.test(e.key));
      }
      if (this.editing && t.closest('.mdw-pm-raw-src')) return true;
      if (event.type === 'click' && t.closest('.mdw-cb')) return true;
      return false;
    }
    ignoreMutation() { return true; }
    destroy() {
      this.unregister();
      this.editing = false;
      this.srcEl = null;
      this.blurArmed = false;
      this.focusLatched = false;
      this.finishing = false;
    }
  };
}
