// 查找条的 React 状态：查询/序号推给插件（装饰按当前 doc 现算），计数与跳转现取视图。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { editorViewCtx } from '@milkdown/kit/core';
import { TextSelection } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import type { Crepe } from '@milkdown/crepe';
import { findKey, findMatches } from './find.js';

export interface CrepeFind {
  open: boolean;
  query: string;
  index: number;
  total: number;
  inputRef: RefObject<HTMLInputElement | null>;
  setQuery: (q: string) => void;
  next: () => void;
  prev: () => void;
  close: () => void;
  openFind: () => void;
}

export function useCrepeFind(crepeRef: RefObject<Crepe | null>, body: string): CrepeFind {
  const [open, setOpen] = useState(false);
  const [query, setQueryState] = useState('');
  const [index, setIndex] = useState(0);
  const [total, setTotal] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const withView = useCallback((fn: (view: EditorView) => void) => {
    const crepe = crepeRef.current;
    if (!crepe) return;
    try { crepe.editor.action((ctx) => fn(ctx.get(editorViewCtx))); } catch { /* 未就绪/已销毁 */ }
  }, [crepeRef]);

  // 计数跟查询与正文走（正文变了才重数，装饰本身由插件按当前 doc 现算）
  useEffect(() => {
    if (!open || !query) { setTotal(0); return; }
    withView((view) => setTotal(findMatches(view.state.doc, query).length));
  }, [open, query, body, withView]);

  // 查询/序号 → 插件状态；关闭时把 query 清空，装饰跟着消失
  useEffect(() => {
    withView((view) => {
      view.dispatch(view.state.tr.setMeta(findKey, { query: open ? query : '', index }).setMeta('addToHistory', false));
    });
  }, [open, query, index, withView]);

  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  const jump = useCallback((delta: number) => {
    withView((view) => {
      const hits = findMatches(view.state.doc, query);
      if (!hits.length) return;
      const i = (index + delta + hits.length) % hits.length;
      const hit = hits[i];
      if (!hit) return;
      setIndex(i);
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, hit.from, hit.to)));
      view.dom.querySelector('.mdw-pm-find-hit.is-current')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      view.focus();
    });
  }, [withView, query, index]);

  const setQuery = useCallback((q: string) => { setQueryState(q); setIndex(0); }, []);
  const close = useCallback(() => {
    setOpen(false);
    setQueryState('');
    setIndex(0);
    withView((view) => view.focus());
  }, [withView]);
  const openFind = useCallback(() => {
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  return { open, query, index, total, inputRef, setQuery, next: () => jump(1), prev: () => jump(-1), close, openFind };
}
