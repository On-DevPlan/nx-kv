// listItem 的 NodeView（M2）：前缀标记符/复选框用 contenteditable=false 容器现画，
// contentDOM 承载段落——整块树都在 PM 的可编辑树里，Delete/Backspace/跨块划选原生生效。
// 架构抄 BlockNote CheckListItem：marker 容器 + contentDOM；点击复选框 = setNodeMarkup 翻 box attr。
import type { EditorView, NodeView, ViewMutationRecord } from 'prosemirror-view';
import type { Node as PmNode } from 'prosemirror-model';

export class ListItemView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private node: PmNode;
  private view: EditorView;
  private getPos: () => number | undefined;
  private markEl: HTMLElement;

  constructor(node: PmNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    const dom = document.createElement('li');
    dom.className = 'mdw-li';
    // 标记符/正文一律 div（仓库约定：contenteditable 树内不用 span 承载行结构）
    const mark = document.createElement('div');
    mark.className = 'mdw-li-mark';
    mark.contentEditable = 'false';
    mark.setAttribute('aria-hidden', 'true');
    // 标记符上的按键/点击不留给 PM（这里没有光标语义），其余全部放行
    mark.addEventListener('mousedown', (e) => e.preventDefault());
    mark.addEventListener('click', () => this.onMarkClick());
    const body = document.createElement('div');
    body.className = 'mdw-li-body';
    this.dom = dom;
    this.markEl = mark;
    this.contentDOM = body;
    dom.append(mark, body);
    this.renderMark();
  }

  /** 待办项的复选框三态翻转：[ ]↔[x]；普通项的标记符点击无语义。 */
  private onMarkClick() {
    const box = String(this.node.attrs.box ?? '');
    if (!box) return;
    const pos = this.getPos();
    if (pos == null || !this.view.editable) return;
    const next = box === '[x]' || box === '[X]' ? '[ ]' : '[x]';
    this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, box: next }));
  }

  private renderMark() {
    const box = String(this.node.attrs.box ?? '');
    this.dom.classList.toggle('is-todo', !!box);
    if (box) {
      const checked = box === '[x]' || box === '[X]';
      this.markEl.className = 'mdw-li-mark mdw-cb';
      this.markEl.textContent = checked ? '☑' : '☐';
      this.dom.classList.toggle('done', checked);
      return;
    }
    this.markEl.className = 'mdw-li-mark';
    this.markEl.textContent = this.node.attrs.num != null
      ? `${Number(this.node.attrs.num)}${String(this.node.attrs.delim ?? '.')}`
      : '•';
  }

  update(node: PmNode) {
    if (node.type !== this.node.type) return false;
    const attrsChanged = ['indent', 'marker', 'box', 'num', 'delim'].some((k) => node.attrs[k] !== this.node.attrs[k]);
    this.node = node;
    if (attrsChanged) this.renderMark();
    return true;
  }

  // 只有标记符区是自己管的；contentDOM 里的变更必须交回 PM（否则输入不落文档）
  ignoreMutation(mutation: ViewMutationRecord) {
    const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
    return !target || !this.contentDOM.contains(target);
  }

  stopEvent(event: Event) {
    const t = event.target;
    if (t instanceof Node && this.markEl.contains(t)) return true;
    return false;
  }

  destroy() {
    this.dom.remove();
  }
}
