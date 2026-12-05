import { useCallback, useEffect, useRef, useState } from 'react';
import type { SelectionInfo } from '../../components/md/editor/types.js';

export function useSelMenu({ id }: { id: string }) {
  const [selMenu, setSelMenu] = useState<SelectionInfo | null>(null);
  const lastSel = useRef('');

  useEffect(() => {
    setSelMenu(null);
    lastSel.current = '';
  }, [id]);

  useEffect(() => {
    const close = () => setSelMenu(null);
    document.addEventListener('scroll', close, true);
    return () => document.removeEventListener('scroll', close, true);
  }, []);

  const onEditorTextSel = useCallback((info: SelectionInfo | null) => {
    if (!info?.text) {
      setSelMenu(null);
      return;
    }
    lastSel.current = info.text;
    setSelMenu({
      ...info,
      x: Math.min(window.innerWidth - 300, Math.max(8, info.x)),
      y: Math.min(window.innerHeight - 120, Math.max(8, info.y)),
    });
  }, []);

  const closeSelMenu = useCallback(() => {
    setSelMenu(null);
    lastSel.current = '';
  }, []);

  return { selMenu, setSelMenu, lastSel, onEditorTextSel, closeSelMenu };
}
