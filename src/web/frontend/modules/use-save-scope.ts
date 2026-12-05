// 面板侧的「Ctrl/⌘+S 归我」登记：给根节点挂 ref，把保存职责交给全局入口（save-shortcut.ts）。
//
// 用回调 ref + state 而不是 useEffect([])：任务页在数据到位前渲染的是「载入中…」，
// 根节点根本不存在，一次性 effect 会永远登记不上。
import { useEffect, useRef, useState } from 'react';
import { registerSaveScope } from './save-shortcut.js';

export function useSaveScope(save: () => void) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!el) return undefined;
    return registerSaveScope({ root: el, save: () => saveRef.current() });
  }, [el]);
  return setEl;
}
