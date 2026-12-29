// React 包装：canvas 生命周期用 useRef + useEffect 管理，切页签正确挂载/卸载。
import { useEffect, useRef } from 'react';
import { ChainTreeCanvas } from './chain-tree-canvas.js';
import { readTheme } from './canvas-renderer.js';
import type { ChainTreeNode } from '../../dir/task-utils.js';

interface Props {
  tree: ChainTreeNode;
  activeId: string;
  collapsed: Set<string>;
  /** 自增一次 = 把整棵树 fit 回视口（面板的「↺ 全览」按钮，#406） */
  recenterSignal?: number;
  onOpen: (node: ChainTreeNode) => void;
  onCollapseChange: (collapsed: Set<string>) => void;
}

export default function ChainTreeCanvasView({
  tree, activeId, collapsed, recenterSignal = 0, onOpen, onCollapseChange,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<ChainTreeCanvas | null>(null);
  const cbRef = useRef({ onOpen, onCollapseChange });
  const firstProps = useRef(true);
  cbRef.current = { onOpen, onCollapseChange };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const ctrl = new ChainTreeCanvas();
    ctrlRef.current = ctrl;
    ctrl.mount(host, {
      onOpen: (node) => cbRef.current.onOpen(node),
      onCollapseChange: (next) => cbRef.current.onCollapseChange(next),
    });
    // 页面初次挂载时容器可能还是 0 高；ResizeObserver 会在拿到尺寸后重算 fit
    ctrl.update(tree, activeId, collapsed, readTheme());
    return () => {
      ctrl.destroy();
      ctrlRef.current = null;
    };
    // 挂载/卸载只跟容器走；后续树/当前任务/折叠变化走下面的 effect
  }, []);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    if (firstProps.current) {
      firstProps.current = false;
      return;
    }
    if (ctrl.snapshot().collapsed !== collapsed) ctrl.setCollapsed(collapsed, tree, activeId);
    else ctrl.update(tree, activeId, collapsed, readTheme());
  }, [tree, activeId, collapsed]);

  // 「重新定位」：信号自增 → 视口复位到整棵树可见（#406）
  useEffect(() => {
    if (!recenterSignal) return;
    ctrlRef.current?.recenter();
  }, [recenterSignal]);

  return <div className="kchain-map" ref={hostRef} />;
}
