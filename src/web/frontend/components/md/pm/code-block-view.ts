// 代码块 NodeView（镜像 BlockNote createCodeBlock：pre>code 可编辑正文 + 语言下拉）。
// 整树在 PM 可编辑树里（contentDOM=code），Delete/跨块划选原生生效；语言下拉改写
// fenceOpen 的语言段（info string 其余部分保留，见 withFenceLanguage）。
import type { EditorView, NodeView, ViewMutationRecord } from 'prosemirror-view';
import type { Node as PmNode } from 'prosemirror-model';
import { fenceLanguage, withFenceLanguage } from '../../../modules/md/pm/blocks/code/block.js';

/** 常用语言清单（native select，零依赖；BlockNote 用搜索下拉，MVP 收敛）。 */
const LANGS = ['text', 'js', 'ts', 'json', 'bash', 'py', 'html', 'css', 'rs', 'go', 'sql', 'yaml', 'md', 'c', 'cpp', 'java'];

export interface CodeBlockViewCtor {
  new (node: PmNode, view: EditorView, getPos: () => number | undefined): NodeView;
}

export function createCodeBlockView(): CodeBlockViewCtor {
  return class CodeBlockView implements NodeView {
    dom: HTMLElement;
    contentDOM: HTMLElement;
    private node: PmNode;
    private view: EditorView;
    private getPos: () => number | undefined;
    private select: HTMLSelectElement;

    constructor(node: PmNode, view: EditorView, getPos: () => number | undefined) {
      this.node = node;
      this.view = view;
      this.getPos = getPos;
      const dom = document.createElement('div');
      dom.className = 'mdw-pm-code';
      const bar = document.createElement('div');
      bar.className = 'mdw-pm-code-bar';
      bar.contentEditable = 'false';
      const select = document.createElement('select');
      select.className = 'mdw-code-lang';
      select.setAttribute('aria-label', '代码语言');
      for (const lang of LANGS) {
        const opt = document.createElement('option');
        opt.value = lang;
        opt.textContent = lang;
        select.append(opt);
      }
      select.addEventListener('mousedown', (e) => e.stopPropagation());
      select.addEventListener('change', () => this.setLanguage(select.value));
      bar.append(select);
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      pre.append(code);
      dom.append(bar, pre);
      this.select = select;
      this.dom = dom;
      this.contentDOM = code;
      this.syncSelect();
    }

    private setLanguage(lang: string) {
      const pos = this.getPos();
      if (pos == null || !this.view.editable) return;
      this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, {
        ...this.node.attrs,
        fenceOpen: withFenceLanguage(String(this.node.attrs.fenceOpen ?? '```'), lang),
      }));
    }

    private syncSelect() {
      const lang = fenceLanguage(String(this.node.attrs.fenceOpen ?? '```'));
      const known = [...this.select.options].some((o) => o.value === lang);
      // 清单外的语言（如 kts）：动态补一项，别静默改写用户原文
      if (lang && !known) {
        const opt = document.createElement('option');
        opt.value = lang;
        opt.textContent = lang;
        this.select.prepend(opt);
      }
      this.select.value = lang || 'text';
    }

    update(node: PmNode) {
      if (node.type !== this.node.type) return false;
      const attrsChanged = node.attrs.fenceOpen !== this.node.attrs.fenceOpen;
      this.node = node;
      if (attrsChanged) this.syncSelect();
      return true;
    }

    // 只有语言下拉是自己管的；contentDOM 变更必须交回 PM
    ignoreMutation(mutation: ViewMutationRecord) {
      const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      return !target || !this.contentDOM.contains(target);
    }

    stopEvent(event: Event) {
      const t = event.target;
      if (t instanceof Node && this.select.contains(t)) return true;
      return false;
    }

    destroy() {
      this.dom.remove();
    }
  };
}
