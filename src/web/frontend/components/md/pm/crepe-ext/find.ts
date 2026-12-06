// 查找桥：Mod-f 查找条的高亮插件。口径照旧栈 pm-plugins.findPlugin，
// 依赖换成 @milkdown/prose（自洽，E5 删旧栈后不缺口）。
import { Plugin, PluginKey } from '@milkdown/prose/state';
import { Decoration, DecorationSet } from '@milkdown/prose/view';
import type { Node as PmNode } from '@milkdown/prose/model';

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
    return true;
  });
  return out.sort((a, b) => a.from - b.from);
}

interface FindState { query: string; index: number }
export const findKey = new PluginKey<FindState>('nxkv-crepe-find');

export function findPlugin(): Plugin<FindState> {
  return new Plugin<FindState>({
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
        if (!matches.length) return null;
        return DecorationSet.create(state.doc, matches.map((m, i) => Decoration.inline(m.from, m.to, {
          class: i === cur.index % matches.length ? 'mdw-pm-find-hit is-current' : 'mdw-pm-find-hit',
        })));
      },
    },
  });
}
