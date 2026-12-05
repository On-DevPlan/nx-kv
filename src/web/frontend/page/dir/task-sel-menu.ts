import { useCallback, useEffect, useRef, useState } from 'react';
import type { SelectionInfo } from '../../components/md/editor/types.js';

// 键盘/程序化改选区（Shift+方向键、Ctrl+A）连续触发时防抖；拖动中完全不出面板。
const SHOW_DELAY = 160;

export function useSelMenu({ id }: { id: string }) {
  const [selMenu, setSelMenu] = useState<SelectionInfo | null>(null);
  const lastSel = useRef('');
  const pending = useRef<SelectionInfo | null>(null);
  const timer = useRef<number | null>(null);
  const dragging = useRef(false);

  const clearTimer = useCallback(() => {
    if (timer.current == null) return;
    window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const flush = useCallback(() => {
    clearTimer();
    const info = pending.current;
    pending.current = null;
    if (!info?.text) return;
    lastSel.current = info.text;
    setSelMenu({
      ...info,
      x: Math.min(window.innerWidth - 300, Math.max(8, info.x)),
      y: Math.min(window.innerHeight - 120, Math.max(8, info.y)),
    });
  }, [clearTimer]);

  const closeSelMenu = useCallback(() => {
    clearTimer();
    pending.current = null;
    setSelMenu(null);
    lastSel.current = '';
  }, [clearTimer]);

  useEffect(() => {
    closeSelMenu();
  }, [id, closeSelMenu]);

  useEffect(() => {
    const close = () => closeSelMenu();
    document.addEventListener('scroll', close, true);
    return () => document.removeEventListener('scroll', close, true);
  }, [closeSelMenu]);

  // 划线期间不弹面板：mousedown 先收面板并停掉待发计时，mouseup 后等防抖窗口走完再落位。
  // 统一走 SHOW_DELAY：PM 在 mouseup 里还会补一次选区事务，0ms flush 会先落在旧坐标上再跳一次。
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('#mdw-sel-menu')) return;
      dragging.current = true;
      clearTimer();
      pending.current = null;
      setSelMenu(null);
    };
    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      clearTimer();
      timer.current = window.setTimeout(flush, SHOW_DELAY);
    };
    // 在窗口外松手收不到 mouseup：靠无按键的 mousemove 兜底复位，否则后续键盘选区永远不出面板。
    const onMove = (e: MouseEvent) => {
      if (dragging.current && e.buttons === 0) onUp();
    };
    const onBlur = () => {
      dragging.current = false;
      clearTimer();
      pending.current = null;
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('mouseup', onUp, true);
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('blur', onBlur);
      clearTimer();
    };
  }, [clearTimer, flush]);

  const onEditorTextSel = useCallback((info: SelectionInfo | null) => {
    if (!info?.text) {
      clearTimer();
      pending.current = null;
      setSelMenu(null);
      return;
    }
    pending.current = info;
    if (dragging.current) return;
    clearTimer();
    timer.current = window.setTimeout(flush, SHOW_DELAY);
  }, [clearTimer, flush]);

  return { selMenu, setSelMenu, lastSel, onEditorTextSel, closeSelMenu };
}
