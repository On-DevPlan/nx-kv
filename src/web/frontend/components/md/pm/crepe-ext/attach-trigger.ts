// @ 引用面板桥：触发口径 = 段落里光标前 `@query`（中文 / 英文均可，判定在
// shared/mention 的 mentionQueryAt）；去掉 `/` 分支——crepe 自带 slash 菜单。
// 插入按 embed 解析后的节点形态分两路：行内引用替换 @query，块级（图片块）插在当前块之后。
import { Plugin } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { editorViewCtx, parserCtx } from '@milkdown/kit/core';
import type { Crepe } from '@milkdown/crepe';
import { mentionQueryAt } from '../../../../../../shared/mention.js';

export interface AttachTriggerPos { at: number; caret: number; query?: string; x: number; y: number }

export function attachTriggerPlugin(
  openRef: { current: ((pos: AttachTriggerPos) => void) | null },
  lastKeyRef: { current: string },
): Plugin {
  return new Plugin({
    view: () => ({
      update: (view: EditorView, prevState) => {
        // 旧栈只在 doc 变更后检查；纯选区移动不唤起（doc 节点未变时是同一个对象）
        if (view.state.doc === prevState.doc) return;
        const { $from } = view.state.selection;
        const name = $from.parent.type.name;
        if (name !== 'paragraph' && name !== 'heading') { lastKeyRef.current = ''; return; }
        const before = $from.parent.textBetween(0, $from.parentOffset, '\n');
        const hit = mentionQueryAt(before);
        if (!hit) { lastKeyRef.current = ''; return; }
        const at = $from.start() + hit.at;
        const caret = $from.pos;
        const key = `${at}:${caret}:${hit.query}`;
        if (key === lastKeyRef.current) return;
        lastKeyRef.current = key;
        const coords = view.coordsAtPos(caret);
        openRef.current?.({ at, caret, query: hit.query, x: coords.left, y: coords.bottom + 8 });
      },
    }),
  });
}

/** 选中附件 → 把引用语法插进正文（[at, caret] 是 @query 那一段） */
export function insertEmbed(crepe: Crepe, embed: string, at: number, caret: number): void {
  try {
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const first = ctx.get(parserCtx)(embed)?.firstChild;
      if (!first) return;
      const tr = view.state.tr;
      if (first.isTextblock) {
        tr.replaceWith(at, caret, first.content);
      } else {
        tr.delete(at, caret);
        tr.insert(tr.doc.resolve(at).after(), first);
      }
      view.dispatch(tr);
      view.focus();
    });
  } catch { /* 未就绪 */ }
}
