// 图片块 NodeView（镜像 BlockNote blocks/Image 的 render：img 叶子 + 块选中态）。
// url 解析与阅读态 imageSyntax 同口径：fileId → 面板内容端点；name→url 映射兜底
// （v1 老数据）；非安全协议降级为行内代码原样可见。
import type { EditorView, NodeView } from 'prosemirror-view';
import type { Node as PmNode } from 'prosemirror-model';
import { looksLikeFileId } from '../../../../../shared/attach.js';
import type { Attachment } from '../attachments/attach-common.js';

export interface ImageViewBlockViewCtor {
  new (node: PmNode, view: EditorView, getPos: () => number | undefined): NodeView;
}

export function createImageViewBlockView(getAttachments: () => Attachment[]): ImageViewBlockViewCtor {
  return class ImageViewBlockView implements NodeView {
    dom: HTMLElement;
    private node: PmNode;
    private attachmentsOf: () => Attachment[];

    constructor(node: PmNode) {
      this.node = node;
      this.attachmentsOf = getAttachments;
      const dom = document.createElement('div');
      dom.className = 'mdw-pm-image';
      dom.append(document.createElement('img'));
      this.dom = dom;
      this.render();
    }

    private render() {
      const url = String(this.node.attrs.url ?? '');
      const alt = String(this.node.attrs.alt ?? '');
      // url 字段是外部数据边界（string 或 href 对象），按 attach-common:163 同口径取串
      const hit = this.attachmentsOf().find((a) => a.name === url);
      const mapped = hit ? (typeof hit.url === 'string' ? hit.url : hit.url?.href ? String(hit.url.href) : '') : '';
      const raw = looksLikeFileId(url) ? `/api/file/content/${url}` : mapped || url;
      // `/api/` 是面板同源内容端点（fileId 直出），与外链协议一并放行
      const safe = /^(data:|blob:|https?:|#|\/api\/)/.test(raw) ? raw : '';
      const img = this.dom.firstChild as HTMLImageElement;
      if (safe) {
        img.src = safe;
        img.alt = alt;
        this.dom.title = '双击看大图';
        img.style.display = '';
      } else {
        img.removeAttribute('src');
        img.style.display = 'none';
        this.dom.classList.add('is-fallback');
        this.dom.textContent = `![${alt}](${url})`;
        this.dom.title = '';
      }
    }

    update(node: PmNode) {
      if (node.type !== this.node.type) return false;
      const changed = ['alt', 'url'].some((k) => node.attrs[k] !== this.node.attrs[k]);
      this.node = node;
      if (changed) {
        this.dom.classList.remove('is-fallback');
        this.dom.textContent = '';
        this.dom.append(document.createElement('img'));
        this.render();
      }
      return true;
    }

    // 纯叶子渲染，全部自管
    ignoreMutation() { return true; }

    destroy() {
      this.dom.remove();
    }
  };
}
