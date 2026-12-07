// 侧栏拖拽编排 hook：起拖 → 悬停落点提示 → 落下（#314：只有编辑态允许起拖）。
// 落点规则与落点应用是纯函数，留在 drag.ts；这里只管事件与提示态。
import { useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import { canDrop, zoneOf, applyDrop } from './drag.js';
import type { DragRow, DropZone } from './drag.js';
import type { SideRow } from './model.js';
import type { Prefs } from '../../types.js';

export interface UseSidebarDragArgs {
  prefs: Partial<Prefs>;
  patchPrefs?: (patch: Partial<Prefs> | ((prev: Prefs) => Partial<Prefs>)) => void;
  /** 编辑态开关（与行上的 draggable 同源） */
  editing: boolean;
  /** 当前可见行的排序键（渲染序）——平铺排序以它为底，见 applyDrop 的 visible */
  visibleKeys?: readonly string[];
}

export function useSidebarDrag({ prefs, patchPrefs, editing, visibleKeys }: UseSidebarDragArgs) {
  const dragRef = useRef<DragRow | null>(null);                // {type,key|id,name}
  const [dropHint, setDropHint] = useState<{ id: string; zone: DropZone } | null>(null); // {key|id, zone}

  const onDragStart = (e: ReactDragEvent<HTMLButtonElement>, row: SideRow) => {
    if (!editing) return;
    dragRef.current = { type: row.type, key: row.key, id: row.id, name: row.name };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', row.type + ':' + (row.key || row.id));
    e.currentTarget.classList.add('dragging');
  };
  const onDragEnd = (e: ReactDragEvent<HTMLButtonElement>) => {
    dragRef.current = null;
    setDropHint(null);
    e.currentTarget?.classList?.remove('dragging');
  };
  const onDragOver = (e: ReactDragEvent<HTMLButtonElement>, row: SideRow) => {
    if (!dragRef.current) return;
    e.preventDefault();
    const zone = zoneOf(e, e.currentTarget);
    if (canDrop(dragRef.current, row, zone)) {
      e.dataTransfer.dropEffect = 'move';
      const id = row.key || String(row.id);
      // 同值去重：dragover 事件高频触发，id+zone 没变就复用旧对象——
      // 每次都造新对象会让 React 判定为变化，整棵侧栏树逐事件重渲染。
      setDropHint((h) => (h && h.id === id && h.zone === zone ? h : { id, zone }));
    } else {
      setDropHint((h) => (h ? null : h));
    }
  };
  const onDragLeave = () => setDropHint((h) => (h ? null : h));
  const onDrop = (e: ReactDragEvent<HTMLButtonElement>, row: SideRow) => {
    e.preventDefault();
    const drag = dragRef.current;
    dragRef.current = null;
    setDropHint(null);
    if (!drag) return;
    const zone = zoneOf(e, e.currentTarget);
    if (!canDrop(drag, row, zone)) return;
    patchPrefs?.(applyDrop(prefs, drag, row, zone, visibleKeys));
  };
  const onTreeDropTail = (e: ReactDragEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDropHint(null);
    if (!drag || drag.type !== 'repo') return;
    e.preventDefault();
    const key = drag.key;
    // 仓库行必然带 key（rKey 用它排序）；缺失时无法写入排序，直接放弃
    if (!key) return;
    const order = [...(visibleKeys?.length ? visibleKeys : prefs.order || [])].filter((k) => k !== key);
    order.push(key);
    patchPrefs?.({ order });
  };

  return { dragRef, dropHint, onDragStart, onDragEnd, onDragOver, onDragLeave, onDrop, onTreeDropTail };
}
