// 数学块 NodeView（镜像 BlockNote math-block：preview 渲染 + 可编辑 latex 正文）。
// BlockNote 用弹窗编辑（React spec），nx-kv 用「预览在上 + 源码在下」同屏形态——
// contentDOM 承载 latex 正文（code:true 可编辑），预览 contenteditable=false，
// update 时重渲染（零依赖 latex 渲染器与阅读态同源）。
import type { EditorView, NodeView, ViewMutationRecord } from 'prosemirror-view';
import type { Node as PmNode } from 'prosemirror-model';
import { mathExprOf } from '../../../modules/md/pm/blocks/math/block.js';
import { renderLatex } from '../model/math/latex.js';

export interface MathBlockViewCtor {
  new (node: PmNode, view: EditorView, getPos: () => number | undefined): NodeView;
}

export function createMathBlockView(): MathBlockViewCtor {
  return class MathBlockView implements NodeView {
    dom: HTMLElement;
    contentDOM: HTMLElement;
    private node: PmNode;
    private preview: HTMLElement;

    constructor(node: PmNode) {
      this.node = node;
      const dom = document.createElement('div');
      dom.className = 'mdw-pm-math';
      const preview = document.createElement('div');
      preview.className = 'mdw-pm-math-preview md-math-block';
      preview.contentEditable = 'false';
      const src = document.createElement('pre');
      src.className = 'mdw-pm-math-src';
      const code = document.createElement('code');
      src.append(code);
      dom.append(preview, src);
      this.preview = preview;
      this.dom = dom;
      this.contentDOM = code;
      this.renderPreview();
    }

    private renderPreview() {
      const expr = mathExprOf(this.node);
      this.preview.innerHTML = renderLatex(expr);
    }

    update(node: PmNode) {
      if (node.type !== this.node.type) return false;
      const textChanged = node.textContent !== this.node.textContent;
      const openChanged = node.attrs.open !== this.node.attrs.open;
      this.node = node;
      if (textChanged || openChanged) this.renderPreview();
      return true;
    }

    // 只有预览是自己管的；contentDOM 变更必须交回 PM
    ignoreMutation(mutation: ViewMutationRecord) {
      const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      return !target || !this.contentDOM.contains(target);
    }

    destroy() {
      this.dom.remove();
    }
  };
}
