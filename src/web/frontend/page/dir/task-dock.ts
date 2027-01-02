// 底部状态栏 / 抽屉（#79，VSCode 风）——状态与交互集中在这里。
// 高度拖拽的手感判定在 dock-drag.ts（纯函数，可单测）：满高吸附带 + 退出死区。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MouseEvent as ReactMouseEvent, RefObject, SetStateAction } from 'react';
import { DOCK_MIN, startDockDrag, stepDockDrag } from './dock-drag.js';

export { DOCK_MIN };

/** useDock 的返回面（抽屉开关、页签、高度与被拖拽句柄）。 */
export interface DockState {
  dockOpen: boolean;
  setDockOpen: Dispatch<SetStateAction<boolean>>;
  dockTab: string;
  setDockTab: Dispatch<SetStateAction<string>>;
  dockH: number;
  dockHRef: RefObject<number>;
  dockRef: RefObject<HTMLDivElement | null>;
  dockMax: boolean;
  setDockMax: Dispatch<SetStateAction<boolean>>;
  dockPrevHRef: RefObject<number>;
  showDockTab: (tab: string) => void;
  onDockDragStart: (e: ReactMouseEvent<HTMLDivElement>) => void;
  toggleDockMax: () => void;
}

/**
 * 抽屉能到的满高 = 宿主高 − 不可压缩的兄弟（状态栏 + 面板前面的固定头）。
 *
 * 为什么不能只减状态栏：mdw-top（面包屑）/ mdw-toolbar 是 flex:none，不会跟着收缩。
 * 只减状态栏的话，拖满时它们仍占着高度，总和超过宿主 → overflow:hidden 把面板底部裁掉。
 * 满高要让编辑区（flex:1 / min-height:0）被压到 0，其余正好铺满。
 */
function maxHeightOf(dockRef: RefObject<HTMLDivElement | null>): number {
  const el = dockRef.current;
  const host = el?.parentElement;
  if (!el || !host) return Math.max(DOCK_MIN, Math.round(window.innerHeight));
  let fixed = 0;
  const sbar = el.nextElementSibling as HTMLElement | null;
  if (sbar) fixed += sbar.offsetHeight;
  for (let n = el.previousElementSibling; n; n = n.previousElementSibling) {
    const cs = getComputedStyle(n as HTMLElement);
    if (cs.flexGrow === '0' && cs.flexShrink === '0') fixed += (n as HTMLElement).offsetHeight;
  }
  // -1：clientHeight 向下取整、兄弟高度各自取整，累加可能比真实可用高多出 1px；
  // 不留这 1px 会把最下面的状态栏顶出 overflow:hidden 的可视区。
  return Math.max(DOCK_MIN, Math.round(host.clientHeight - fixed) - 1);
}

/**
 * @param ns 存储命名空间（默认 'task'）。文档页用 'doc'——两个页面的面板高度 /
 *           开合 / 当前 tab 各记各的，不互相串（同一物理位置，不同宿主）。
 * @param defaultOpen 首次进入（localStorage 里还没有记录）时的开合。任务页默认开
 *            （附件是交付主路径）；文档页默认收（编辑正文为主，入口留在状态栏）。
 */
export function useDock(ns = 'task', defaultOpen = true): DockState {
  // 键名拼装收进 useCallback：它进 effect / 拖拽回调的依赖表，不能在渲染里裸建
  const k = useCallback((s: string) => `nxkv.${ns}Dock${s}`, [ns]);
  const [dockOpen, setDockOpen] = useState(() => {
    const v = localStorage.getItem(k('Open'));
    return v === null ? defaultOpen : v !== '0';
  });
  const [dockTab, setDockTab] = useState(() => localStorage.getItem(k('Tab')) || 'attach');
  const [dockH, setDockH] = useState(() => {
    const v = Number(localStorage.getItem(k('H')));
    return Number.isFinite(v) && v >= DOCK_MIN ? v : 176;
  });
  const dockHRef = useRef(dockH);
  dockHRef.current = dockH;
  const dockRef = useRef<HTMLDivElement | null>(null);
  const [dockMax, setDockMax] = useState(false);
  const dockPrevHRef = useRef(176);

  useEffect(() => {
    localStorage.setItem(k('Open'), dockOpen ? '1' : '0');
  }, [dockOpen, k]);
  useEffect(() => {
    localStorage.setItem(k('Tab'), dockTab);
  }, [dockTab, k]);

  // 满高现在可以存到「整页」：窗口再变小 / 换宿主页面时，存量高度可能超过新的满高
  // （flex:none 不收缩 → 总和超过 mdw-main → overflow:hidden 把状态栏裁掉）。
  // 开面板时与每次 resize 各夹一次；不超过就不 setState（避免无谓重渲染）。
  useEffect(() => {
    if (!dockOpen) return undefined;
    const clamp = () => {
      const max = maxHeightOf(dockRef);
      if (dockHRef.current > max) {
        dockHRef.current = max;
        setDockH(max);
        localStorage.setItem(k('H'), String(max));
      }
    };
    clamp();
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, [dockOpen, k]);

  const showDockTab = useCallback((tab: string) => {
    setDockTab(tab);
    setDockOpen(true);
  }, []);

  const onDockDragStart = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      if (!dockOpen) return;
      e.preventDefault();
      const startY = e.clientY;
      let drag = startDockDrag(dockHRef.current, maxHeightOf(dockRef));
      // 起拖先夹一次：窗口变小后存的高度可能已超过满高。
      dockHRef.current = drag.baseH;
      setDockH(drag.baseH);
      setDockMax(drag.snapped);
      const move = (ev: MouseEvent) => {
        const wasSnapped = drag.snapped;
        const step = stepDockDrag(drag, startY, ev.clientY);
        drag = step.state;
        // 拖拽吸附也记一份「吸附前高度」：之后点还原回到拖到这里之前，而不是上次 toggle 的旧值
        if (!wasSnapped && step.state.snapped) dockPrevHRef.current = dockHRef.current;
        dockHRef.current = step.height;
        setDockH(step.height);
        setDockMax(step.state.snapped);
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        localStorage.setItem(k('H'), String(dockHRef.current));
      };
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'row-resize';
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    },
    [dockOpen, k]
  );

  const toggleDockMax = useCallback(() => {
    if (dockMax) {
      dockHRef.current = dockPrevHRef.current;
      setDockH(dockPrevHRef.current);
      setDockMax(false);
      return;
    }
    dockPrevHRef.current = dockHRef.current;
    const h = maxHeightOf(dockRef);
    dockHRef.current = h;
    setDockH(h);
    setDockMax(true);
  }, [dockMax]);

  return {
    dockOpen, setDockOpen, dockTab, setDockTab, dockH, dockHRef, dockRef,
    dockMax, setDockMax, dockPrevHRef, showDockTab, onDockDragStart, toggleDockMax,
  };
}
