import type { EditorView } from 'prosemirror-view';
import type { SelectionInfo } from './types.js';

export interface SelEmitter {
  schedule: () => void;
  cancel: () => void;
}

interface SelEmitterRefs {
  view: { current: EditorView | null };
  selection: { current: SelectionInfo | null };
  onTextSel: { current: ((info: SelectionInfo | null) => void) | null | undefined };
  onClose: { current: (() => void) | null | undefined };
}

// 划线时一帧内多个 mousemove 事务都会改选区，而 selectionInfo 里的 coordsAtPos 会强制布局，
// 所以只标记「本帧待算」，下一帧统一读一次；destroy 时必须 cancel，否则回调打到已销毁的 view。
export function createSelEmitter(
  read: (view: EditorView) => SelectionInfo | null,
  { view, selection, onTextSel, onClose }: SelEmitterRefs,
): SelEmitter {
  let raf: number | null = null;
  return {
    schedule: () => {
      if (raf != null || !view.current) return;
      raf = window.requestAnimationFrame(() => {
        raf = null;
        if (!view.current) return;
        const info = read(view.current);
        selection.current = info;
        onTextSel.current?.(info);
        if (!info) onClose.current?.();
      });
    },
    cancel: () => {
      if (raf == null) return;
      window.cancelAnimationFrame(raf);
      raf = null;
    },
  };
}
