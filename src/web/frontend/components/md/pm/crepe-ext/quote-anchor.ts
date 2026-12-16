// 评论正文里的「> 锚定：」引用块：点了打开「引用原文」子面板（显示被评论的那一段）。
//
// 引用块是服务端拼进评论正文的（`quoteBlock`），这里只做两件事：
//   · 给这类 blockquote 挂装饰（指针 / 提示语），让「可以点」看得见；
//   · 点中它 → 回调页面。点击不吞：光标仍要能落进引用块里编辑。
import { Plugin } from '@milkdown/prose/state';
import { Decoration, DecorationSet } from '@milkdown/prose/view';
import type { Node as PmNode } from '@milkdown/prose/model';
import { isAnchorQuote } from '../../../../../../shared/links/primitives.js';

function isAnchorBlockquote(node: PmNode): boolean {
  return node.type.name === 'blockquote' && isAnchorQuote(node.textContent);
}

export function quoteAnchorPlugin(onClick: () => void): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const out: Decoration[] = [];
        state.doc.descendants((node, pos) => {
          if (isAnchorBlockquote(node)) {
            out.push(Decoration.node(pos, pos + node.nodeSize, {
              class: 'is-anchor-quote',
              title: '点击查看引用的原文',
            }));
          }
          return true;
        });
        return out.length ? DecorationSet.create(state.doc, out) : null;
      },
      handleClick(view, pos) {
        const $pos = view.state.doc.resolve(pos);
        for (let d = $pos.depth; d > 0; d--) {
          const node = $pos.node(d);
          if (node.type.name !== 'blockquote') continue;
          if (isAnchorBlockquote(node)) onClick();
          return false;
        }
        return false;
      },
    },
  });
}