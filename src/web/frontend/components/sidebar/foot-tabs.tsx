// 搜索框下方的选项卡条（#314）：从 sfoot「上移至选项卡」的条目落在这里。
// 选中项显示 icon + 名称，未选中只显示 icon（名称走 title）；右键可移回底部。
import type { MouseEvent as ReactMouseEvent } from 'react';
import { Icon } from '../icons.jsx';
import { FOOT_CUSTOMIZE, demoteToFoot, isFootActive, splitFoot } from './foot-model.js';
import type { FootItem } from './foot-model.js';
import type { MenuState } from './index.js';
import type { AppRoute, Prefs } from '../../types.js';

export interface FootTabsProps {
  route?: Partial<AppRoute>;
  onNavigate?: (hash: string) => void;
  prefs?: Partial<Prefs>;
  patchPrefs?: (patch: Partial<Prefs> | ((prev: Prefs) => Partial<Prefs>)) => void;
  items: FootItem[];
  onToggleEdit: () => void;
  setMenu: (m: MenuState | null) => void;
}

export function FootTabs({
  route,
  onNavigate,
  prefs = {},
  patchPrefs,
  items,
  onToggleEdit,
  setMenu,
}: FootTabsProps) {
  const { tabs } = splitFoot(items, prefs.footTabs, prefs.footMore);
  if (!tabs.length) return null;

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

  return (
    <div className="sb-tabs">
      {tabs.map((item) => {
        const on = item.id === FOOT_CUSTOMIZE ? false : isFootActive(item, route);
        return (
          <button
            key={item.id}
            className={'sb-tab' + (on ? ' on' : '')}
            title={item.label}
            aria-label={item.label}
            onClick={() => (item.hash ? onNavigate?.(item.hash) : onToggleEdit())}
            onContextMenu={(e) => openMenu(e, item)}
          >
            <span className="gico"><Icon name={item.icon} size={15} /></span>
            {on ? <span className="nm">{item.label}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** 编辑态提示条：说清当前能做什么，并给一个明确的退出。 */
export function SideEditBar({ editing, onDone }: { editing: boolean; onDone: () => void }) {
  if (!editing) return null;
  return (
    <div className="sb-editbar">
      <span className="tip">拖拽排序 · 右键上移选项卡 / 移入更多</span>
      <button type="button" className="btn" onClick={onDone}>完成</button>
    </div>
  );
}
