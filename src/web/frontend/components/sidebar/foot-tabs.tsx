// 搜索框下方的选项卡条（#314）：从 sfoot「上移至选项卡」的条目落在这里。
// 选中项显示 icon + 名称，未选中只显示 icon（名称走 title）；右键可移回底部。
// #330：编辑态下选项卡之间也能拖拽排序（选项卡是横排，落点按左右半边判前/后）。
import { useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Icon } from '../icons.jsx';
import { FOOT_CUSTOMIZE, demoteToFoot, isFootActive, reorderIds, splitFoot } from './foot-model.js';
import type { FootItem } from './foot-model.js';
import type { MenuState } from './index.js';
import type { AppRoute, Prefs } from '../../types.js';

export interface FootTabsProps {
  route?: Partial<AppRoute>;
  onNavigate?: (hash: string) => void;
  prefs?: Partial<Prefs>;
  patchPrefs?: (patch: Partial<Prefs> | ((prev: Prefs) => Partial<Prefs>)) => void;
  items: FootItem[];
  /** 编辑态才允许拖拽排序（与 sfoot / 树同源） */
  editing: boolean;
  onToggleEdit: () => void;
  setMenu: (m: MenuState | null) => void;
}

/** 横排落点：左半边 = 排到前面，右半边 = 排到后面。 */
function zoneOfX(e: ReactDragEvent<HTMLElement>, el: HTMLElement): 'before' | 'after' {
  const r = el.getBoundingClientRect();
  return e.clientX - r.left < r.width / 2 ? 'before' : 'after';
}

export function FootTabs({
  route,
  onNavigate,
  prefs = {},
  patchPrefs,
  items,
  editing,
  onToggleEdit,
  setMenu,
}: FootTabsProps) {
  const dragRef = useRef<string | null>(null);
  const [dropHint, setDropHint] = useState<{ id: string; zone: 'before' | 'after' } | null>(null);
  const { tabs } = splitFoot(items, prefs.footTabs, prefs.footMore);

  const openMenu = (e: ReactMouseEvent<HTMLElement>, item: FootItem) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          label: '移回底部',
          icon: 'collapse',
          onClick: () => patchPrefs?.(demoteToFoot(prefs, item.id)),
        },
      ],
    });
  };

  const onDragStart = (e: ReactDragEvent<HTMLButtonElement>, item: FootItem) => {
    dragRef.current = item.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.id);
    e.currentTarget.classList.add('dragging');
  };
  const onDragOver = (e: ReactDragEvent<HTMLButtonElement>, item: FootItem) => {
    const drag = dragRef.current;
    if (!drag || drag === item.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropHint({ id: item.id, zone: zoneOfX(e, e.currentTarget) });
  };
  const onDrop = (e: ReactDragEvent<HTMLButtonElement>, item: FootItem) => {
    e.preventDefault();
    const drag = dragRef.current;
    dragRef.current = null;
    setDropHint(null);
    if (!drag || drag === item.id) return;
    const zone = zoneOfX(e, e.currentTarget);
    patchPrefs?.({ footTabs: reorderIds(tabs.map((it) => it.id), drag, item.id, zone) });
  };
  const onDragEnd = (e: ReactDragEvent<HTMLButtonElement>) => {
    dragRef.current = null;
    setDropHint(null);
    e.currentTarget.classList.remove('dragging');
  };

  if (!tabs.length) return null;

  return (
    <div className="sb-tabs">
      {tabs.map((item) => {
        const on = item.id === FOOT_CUSTOMIZE ? false : isFootActive(item, route);
        return (
          <button
            key={item.id}
            className={'sb-tab' + (on ? ' on' : '')}
            title={editing ? `${item.label}（拖拽排序 · 右键移回底部）` : item.label}
            aria-label={item.label}
            draggable={editing}
            data-drop={dropHint?.id === item.id ? dropHint.zone : undefined}
            onClick={() => (item.hash ? onNavigate?.(item.hash) : onToggleEdit())}
            onContextMenu={(e) => openMenu(e, item)}
            onDragStart={(e) => onDragStart(e, item)}
            onDragOver={(e) => onDragOver(e, item)}
            onDragLeave={() => setDropHint(null)}
            onDrop={(e) => onDrop(e, item)}
            onDragEnd={onDragEnd}
          >
            <span className="gico"><Icon name={item.icon} size={15} /></span>
            {on ? <span className="nm">{item.label}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * 编辑态提示条：说清当前能做什么，并给一个明确的退出。
 * 两行是写死的短句（不靠自动折行）——窄侧栏里折行会把「更多」劈成两半。
 * 没有选项卡时不提它：提示里出现一个画面上不存在的东西比不提更糟。
 */
export function SideEditBar({ editing, onDone, hasTabs }: { editing: boolean; onDone: () => void; hasTabs: boolean }) {
  if (!editing) return null;
  return (
    <div className="sb-editbar">
      <span className="tip">{`拖拽排序：${hasTabs ? '树 / 选项卡 / 底部' : '树 / 底部'}\n拖进「更多」收起`}</span>
      <button type="button" className="btn" onClick={onDone}>完成</button>
    </div>
  );
}
