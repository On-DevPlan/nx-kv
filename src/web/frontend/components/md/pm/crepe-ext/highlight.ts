// E2：==高亮== 的 milkdown 扩展。remark 原生不产 highlight 节点——解析用 $remark
// 把 `==…==` 文本合成 mdast highlight 节点（口径同阅读态 ext.ts），序列化给 processor
// 补 toMarkdown handler（==文本==）；mark 的 toDOM 复用阅读态 <mark> 标签约定。
// crepe/preset 不认识这个语法，编辑体验（输入即高亮）由 input rule 提供。
import { $inputRule, $markSchema, $remark } from '@milkdown/kit/utils';
import { markRule } from '@milkdown/prose';

type MdNode = { type: string; value?: string; children?: MdNode[] };
type MdState = { enter: (t: string) => () => void; containerPhrasing: (n: unknown, o: unknown) => string };

/** mdast 高亮节点 → `==文本==`（镜像 remark-gfm strikethrough 的 handler 形态）。 */
function remarkHighlightPlugin(this: { data(): Record<string, unknown[]> }) {
  const data = this.data();
  (data.toMarkdownExtensions ??= []).push({
    handlers: {
      highlight(node: MdNode, _parent: unknown, state: MdState): string {
        const exit = state.enter('highlight');
        const value = state.containerPhrasing(node, { before: '=', after: '=' });
        exit();
        return '==' + value + '==';
      },
    },
    unsafe: [],
  });
  // 解析变换：text 节点按 ==对== 拆分成 text/highlight 交替（inlineCode/code 的值
  // 不是 children，天然跳过）
  return (tree: MdNode): void => {
    const walk = (nodes: MdNode[]): void => {
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i]!;
        if (n.type === 'text' && typeof n.value === 'string') {
          const parts = String(n.value).split(/==([^=\n]+)==/);
          if (parts.length === 1) continue;
          const out: MdNode[] = [];
          for (let j = 0; j < parts.length; j++) {
            if (j % 2 === 0) {
              if (parts[j]) out.push({ type: 'text', value: parts[j] });
            } else {
              out.push({ type: 'highlight', children: [{ type: 'text', value: parts[j] }] });
            }
          }
          nodes.splice(i, 1, ...out);
          i += out.length - 1;
        } else if (Array.isArray(n.children)) {
          walk(n.children);
        }
      }
    };
    walk(tree.children ?? []);
  };
}

export const remarkHighlight = $remark('nxkvHighlight', () => remarkHighlightPlugin as never);

export const highlightSchema = $markSchema('highlight', () => ({
  parseDOM: [{ tag: 'mark' }],
  toDOM: () => ['mark', 0],
  parseMarkdown: {
    match: (node) => (node as MdNode).type === 'highlight',
    runner: (state, node, markType) => {
      state.openMark(markType);
      state.next((node as MdNode).children as never);
      state.closeMark(markType);
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === 'highlight',
    runner: (state, mark) => {
      state.withMark(mark, 'highlight');
    },
  },
}));

// 口径同旧编辑器 input-rules.ts:163 的 markRule(/==([^=]+)==$/)
export const highlightInputRule = $inputRule((ctx) =>
  markRule(/==([^=\n]+)==$/, highlightSchema.type(ctx))
);
