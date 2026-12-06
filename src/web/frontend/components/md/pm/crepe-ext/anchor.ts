// 评论锚桥（crepe 侧）：crepe 的节点没有持久 block id，所以按旧栈同口径现算
// 「顶层节点 → blockId」（reconcileBlocks：ID 跟内容走），再挂装饰 / 点击 / 闪烁。
// 装饰 class 与 data-cid 沿用旧栈（is-anchored / is-anchored-block / is-anchor-hit），样式不用改。
import { Plugin, PluginKey } from '@milkdown/prose/state';
import { Decoration, DecorationSet } from '@milkdown/prose/view';
import type { EditorView } from '@milkdown/prose/view';
import type { Node as PmNode } from '@milkdown/prose/model';
import { reconcileBlocks } from '../../../../../../shared/blocks/index.js';
import type { BlockIndexRow } from '../../../../../../shared/blocks/index.js';

/** 原文里被评论的一段（与 task-anchor.ts 的 AnchorMark 同形）。 */
export interface AnchorMark {
  blockId: string;
  seq: number;
  start: number;
  end: number;
  cid: number;
  srcLen: number;
}

interface AnchorState {
  marks: AnchorMark[];
  savedIndex: BlockIndexRow[];
  /** 每个顶层节点的 blockId（与 doc 顶层节点同序） */
  ids: string[];
}

export const anchorKey = new PluginKey<AnchorState>('nxkv-crepe-anchor');

/** 顶层节点 → 块源文本（与旧栈 pmDocToBlocks 同位）；serializer 不可用时退回 textContent */
export type BlockText = (node: PmNode) => string;

function posAtChar(node: PmNode, nodeOffset: number, charOffset: number): number {
  let acc = 0;
  let pos: number | null = null;
  node.descendants((child, childPos) => {
    if (pos !== null) return false;
    if (!child.isText) return true;
    const len = child.text?.length ?? 0;
    if (acc + len >= charOffset) {
      pos = nodeOffset + 1 + childPos + (charOffset - acc);
      return false;
    }
    acc += len;
    return true;
  });
  return pos ?? nodeOffset + node.nodeSize - 1;
}

export function anchorPlugin(blockText: BlockText, onAnchorClick: (cid: number) => void): Plugin<AnchorState> {
  return new Plugin<AnchorState>({
    key: anchorKey,
    state: {
      init: () => ({ marks: [], savedIndex: [], ids: [] }),
      apply(tr, value) {
        const meta = tr.getMeta(anchorKey) as { marks?: AnchorMark[]; savedIndex?: BlockIndexRow[] } | undefined;
        const marks = meta?.marks ?? value.marks;
        const savedIndex = meta?.savedIndex ?? value.savedIndex;
        if (!meta && !tr.docChanged) return value;
        // 没有评论就不算映射——绝大多数任务零开销
        if (!marks.length) return { marks, savedIndex, ids: [] };
        const blocks: string[] = [];
        tr.doc.forEach((node) => { blocks.push(blockText(node)); });
        return { marks, savedIndex, ids: reconcileBlocks(savedIndex, blocks).map((r) => r.blockId) };
      },
    },
    props: {
      decorations(state) {
        const st = anchorKey.getState(state);
        if (!st?.marks.length) return null;
        const out: Decoration[] = [];
        state.doc.forEach((node, offset, index) => {
          const id = st.ids[index];
          for (const mark of st.marks) {
            if (mark.blockId !== id) continue;
            // 渲染文本与源文本等长时按块内偏移精确标一段，否则只标整块
            if (node.textContent.length === mark.srcLen && mark.end > mark.start) {
              const from = posAtChar(node, offset, mark.start);
              const to = posAtChar(node, offset, mark.end);
              if (to > from) {
                out.push(Decoration.inline(from, to, { class: 'is-anchored', 'data-cid': String(mark.cid) }));
                continue;
              }
            }
            out.push(Decoration.node(offset, offset + node.nodeSize, { class: 'is-anchored-block', 'data-cid': String(mark.cid) }));
          }
        });
        return DecorationSet.create(state.doc, out);
      },
      handleClick(_view, _pos, event) {
        const el = (event.target as HTMLElement | null)?.closest?.('[data-cid]');
        const cid = Number(el?.getAttribute('data-cid') || 0);
        if (!cid) return false;
        onAnchorClick(cid);
        return false; // 不吞点击：光标仍要能落进被标记的段落
      },
    },
  });
}

/** blockId → 顶层节点 DOM（「定位」跳转的滚动 + 闪烁用）；解析不出返回 null */
export function anchorNodeDom(view: EditorView, blockId: string): HTMLElement | null {
  const st = anchorKey.getState(view.state);
  const idx = st ? st.ids.indexOf(blockId) : -1;
  if (idx < 0) return null;
  let pos = -1;
  view.state.doc.forEach((_node, offset, i) => { if (i === idx) pos = offset; });
  if (pos < 0) return null;
  return view.nodeDOM(pos) as HTMLElement | null;
}
