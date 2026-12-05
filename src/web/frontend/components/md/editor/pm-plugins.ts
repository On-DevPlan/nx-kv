import { Plugin, PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node as PmNode } from 'prosemirror-model';
import { newBlockId } from '../../../../../shared/blocks/index.js';

export interface FindMatch { from: number; to: number }

export function findMatches(doc: PmNode, query: string): FindMatch[] {
  const q = query.toLowerCase();
  const out: FindMatch[] = [];
  if (!q) return out;
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    const text = node.text?.toLowerCase() || '';
    let at = 0;
    while (at <= text.length - q.length) {
      const hit = text.indexOf(q, at);
      if (hit < 0) break;
      out.push({ from: pos + hit, to: pos + hit + q.length });
      at = hit + Math.max(1, q.length);
    }
  });
  return out.sort((a, b) => a.from - b.from);
}

interface FindState { query: string; index: number }
export const findKey = new PluginKey<FindState>('nxkv-pm-find');

export function findPlugin(): Plugin<FindState> {
  return new Plugin({
    key: findKey,
    state: {
      init: () => ({ query: '', index: 0 }),
      apply(tr, value) {
        const next = tr.getMeta(findKey) as Partial<FindState> | undefined;
        return next ? { ...value, ...next } : value;
      },
    },
    props: {
      decorations(state) {
        const cur = findKey.getState(state);
        if (!cur?.query) return null;
        const matches = findMatches(state.doc, cur.query);
        return DecorationSet.create(state.doc, matches.map((m, i) => Decoration.inline(m.from, m.to, {
          class: i === cur.index % matches.length ? 'mdw-pm-find-hit is-current' : 'mdw-pm-find-hit',
        })));
      },
    },
  });
}

export interface AnchorMark {
  blockId: string;
  seq: number;
  start: number;
  end: number;
  cid: number;
  srcLen: number;
}

export const flashKey = new PluginKey<{ blockId: string | null }>('nxkv-flash-block');

export function flashPlugin(): Plugin {
  return new Plugin({
    key: flashKey,
    state: {
      init: () => ({ blockId: null as string | null }),
      apply(tr, value) {
        const meta = tr.getMeta(flashKey) as { blockId?: string | null } | undefined;
        return meta && 'blockId' in meta ? { blockId: meta.blockId || null } : value;
      },
    },
    props: {
      decorations(state) {
        const id = flashKey.getState(state)?.blockId;
        if (!id) return null;
        const out: Decoration[] = [];
        state.doc.forEach((node, offset) => {
          if (node.attrs?.id === id) out.push(Decoration.node(offset, offset + node.nodeSize, { class: 'is-anchor-hit' }));
        });
        return DecorationSet.create(state.doc, out);
      },
    },
  });
}

export function blockIdsPlugin(): Plugin {
  return new Plugin({
    appendTransaction(transactions, _oldState, newState) {
      if (!transactions.some((tr) => tr.docChanged)) return null;
      const tr = newState.tr;
      const seen = new Set<string>();
      let changed = false;
      newState.doc.forEach((node, off) => {
        let id = node.attrs?.id as string | null;
        if (!id || seen.has(id)) {
          id = newBlockId();
          tr.setNodeMarkup(off, undefined, { ...node.attrs, id });
          changed = true;
        }
        seen.add(id);
      });
      return changed ? tr : null;
    },
  });
}

export const anchorMarksKey = new PluginKey<AnchorMark[]>('nxkv-anchor-marks');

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

export function anchorMarksPlugin(): Plugin {
  return new Plugin({
    key: anchorMarksKey,
    state: {
      init: () => [] as AnchorMark[],
      apply(tr, value) { return (tr.getMeta(anchorMarksKey) as AnchorMark[] | undefined) || value; },
    },
    props: {
      decorations(state) {
        const marks = anchorMarksKey.getState(state) || [];
        if (!marks.length) return null;
        const out: Decoration[] = [];
        state.doc.forEach((node, offset) => {
          for (const mark of marks) {
            if (mark.blockId !== node.attrs?.id) continue;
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
    },
  });
}

// 斜杠/附件浮层的键盘优先拦截：useMemo 只建一次，实时状态由回调按事件现取。
export function overlayKeysPlugin(onKey: (event: KeyboardEvent) => boolean): Plugin {
  return new Plugin({
    props: {
      handleKeyDown: (_view: EditorView, event: KeyboardEvent) => onKey(event),
    },
  });
}

