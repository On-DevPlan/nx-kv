// 左下角 sfoot（#314）：插件条目 + 仓库管理。
// 条目可拖拽排序（落点只取前/后），也能直接拖进底部的「…」收进更多（#330）；
// 右键任一条目给「上移至选项卡」+「移入更多」（#330：不藏入口）——
// 移走后从 sfoot 消失，只能经底部「…」面板访问（点条目 = 打开，行尾按钮 = 移回）；
// 「更多」为空时不显示「…」（移入走右键菜单，不需要常驻落点）。
// #351：编辑态下线——常态即可拖拽，不再有「自定义侧边栏」开关。
import { useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Icon } from '../icons.jsx';
import { zoneOf } from './drag.js';
import {
  isFootActive, moveToMore, promoteToTab, reorderIds, restoreFromMore, splitFoot,
} from './foot-model.js';
import type { FootItem } from './foot-model.js';
import type { MenuState } from './index.js';
import type { AppRoute, Prefs } from '../../types.js';

/** 「更多」行的落点 id（它不是条目，拖上去 = 收进更多）。 */
const MORE_DROP = '__more__';

export interface SidebarFootProps {
  route?: Partial<AppRoute>;
  onNavigate?: (hash: string) => void;
  prefs?: Partial<Prefs>;
  patchPrefs?: (patch: Partial<Prefs> | ((prev: Prefs) => Partial<Prefs>)) => void;
  /** 全部条目（含已上移为选项卡的）：排序写回 footOrder 时保留被移走条目的原位 */
  items: FootItem[];
  setMenu: (m: MenuState | null) => void;
}

export default function SidebarFoot({
  route,
  onNavigate,
  prefs = {},
  patchPrefs,
  items,
  setMenu,
}: SidebarFootProps) {
  const dragRef = useRef<string | null>(null);
  const [dropHint, setDropHint] = useState<{ id: string; zone: 'before' | 'after' | 'into' } | null>(null);
  const { foot, more } = splitFoot(items, prefs.footTabs, prefs.footMore);

  const open = (item: FootItem) => {
    if (item.hash) onNavigate?.(item.hash);
  };

  const openMenu = (e: ReactMouseEvent<HTMLElement>, item: FootItem) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          label: '上移至选项卡',
          icon: 'expand',
          onClick: () => patchPrefs?.(promoteToTab(prefs, item.id)),
        },
        'sep' as const,
        {
          label: '移入更多',
          icon: 'dots',
          onClick: () => patchPrefs?.(moveToMore(prefs, item.id)),
        },
      ],
    });
  };

  // #328：「…」面板——列出「更多」里的条目；点条目 = 打开，hover 行尾按钮 = 移回底部
  const openMorePanel = (e: ReactMouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { kind: 'heading' as const, label: more.length ? '更多（已移入的条目）' : '更多（把条目拖到这里）' },
        ...more.map((item) => ({
          label: item.label,
          icon: item.icon,
          onClick: () => {
            if (item.hash) onNavigate?.(item.hash);
          },
          hoverActions: (
            <button
              type="button"
              title={`把「${item.label}」移回底部`}
              aria-label={`把「${item.label}」移回底部`}
              onClick={() => {
                patchPrefs?.(restoreFromMore(prefs, item.id));
                setMenu(null);
              }}
            >
              <Icon name="collapse" size={13} />
            </button>
          ),
        })),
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
    setDropHint({ id: item.id, zone: zoneOf(e, e.currentTarget) === 'before' ? 'before' : 'after' });
  };
  const onDrop = (e: ReactDragEvent<HTMLButtonElement>, item: FootItem) => {
    e.preventDefault();
    const drag = dragRef.current;
    dragRef.current = null;
    setDropHint(null);
    if (!drag || drag === item.id) return;
    const zone = zoneOf(e, e.currentTarget) === 'before' ? 'before' : 'after';
    patchPrefs?.({ footOrder: reorderIds(items.map((it) => it.id), drag, item.id, zone) });
  };
  // #330：「…」是落点——拖上来的条目直接收进更多
  const onMoreDragOver = (e: ReactDragEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropHint((h) => (h && h.id === MORE_DROP ? h : { id: MORE_DROP, zone: 'into' }));
  };
  const onMoreDrop = (e: ReactDragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const drag = dragRef.current;
    dragRef.current = null;
    setDropHint(null);
    if (!drag) return;
    patchPrefs?.(moveToMore(prefs, drag));
  };
  const onDragEnd = (e: ReactDragEvent<HTMLButtonElement>) => {
    dragRef.current = null;
    setDropHint(null);
    e.currentTarget.classList.remove('dragging');
  };

  return (
    <div className="sfoot">
      {foot.map((item) => (
        <button
          key={item.id}
          className={'trow' + (isFootActive(item, route) ? ' active' : '')}
          draggable
          data-drop={dropHint?.id === item.id ? dropHint.zone : undefined}
          title={`${item.label}（拖拽排序 · 右键上移选项卡 / 移入更多）`}
          onClick={() => open(item)}
          onContextMenu={(e) => openMenu(e, item)}
          onDragStart={(e) => onDragStart(e, item)}
          onDragOver={(e) => onDragOver(e, item)}
          onDragLeave={() => setDropHint(null)}
          onDrop={(e) => onDrop(e, item)}
          onDragEnd={onDragEnd}
        >
          <span className="gico"><Icon name={item.icon} /></span>
          <span className="nm">{item.label}</span>
        </button>
      ))}
      {/* #328：「更多」入口——有移入条目才出现；点开面板选条目打开 / 移回 */}
      {more.length > 0 && (
        <button
          className="trow sfoot-more"
          title={more.length ? `更多（${more.length} 项已移入）：点开选择` : '更多：把条目拖到这里收起来'}
          aria-label={more.length ? `更多，${more.length} 项已移入` : '更多（空）'}
          data-drop={dropHint?.id === MORE_DROP ? 'into' : undefined}
          onClick={openMorePanel}
          onDragOver={onMoreDragOver}
          onDragLeave={() => setDropHint(null)}
          onDrop={onMoreDrop}
        >
          <span className="gico"><Icon name="dots" /></span>
          <span className="nm">更多</span>
        </button>
      )}
    </div>
  );
}
