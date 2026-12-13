// 侧栏底部 sfoot（#314 起家）：上层 = 被置顶的功能条目（可拖拽排序，右键上移选项卡 /
// 移入更多）；底层 = **左下角「更多」栏目**（#254）。
// 更多面板列**全部**侧栏功能，行尾一枚 PIN 开关：实色 = 已置顶可见，空心 = 已收起；
// 拖条目到「更多」栏目 = 直接收起（#330）。设置 #360 起落在「更多」行右端——
// 应用级入口（更多 / 设置）同住底栏，品牌区只管面板自身；齿轮不是拖拽落点。
// #351：编辑态下线——常态即可拖拽排序。
import { useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Icon } from '../icons.jsx';
import { zoneOf } from './drag.js';
import {
  isFootActive, moveToMore, promoteToTab, reorderIds, splitFoot, togglePinned,
} from './foot-model.js';
import type { FootItem } from './foot-model.js';
import type { MenuState } from './index.js';
import type { AppRoute, Prefs } from '../../types.js';

/** 「更多」钮的落点 id（它不是条目，拖上去 = 收进更多）。 */
const MORE_DROP = '__more__';

export interface SidebarFootProps {
  route?: Partial<AppRoute>;
  onNavigate?: (hash: string) => void;
  prefs?: Partial<Prefs>;
  patchPrefs?: (patch: Partial<Prefs> | ((prev: Prefs) => Partial<Prefs>)) => void;
  /** 全部条目（含已上移为选项卡 / 已收起的）：排序写回 footOrder 时保留被移走条目的原位 */
  items: FootItem[];
  setMenu: (m: MenuState | null) => void;
  /** 设置（浮动面板）：「更多」行右端（#360）；不给则不渲染 */
  onSettings?: () => void;
}

export default function SidebarFoot({
  route,
  onNavigate,
  prefs = {},
  patchPrefs,
  items,
  setMenu,
  onSettings,
}: SidebarFootProps) {
  const dragRef = useRef<string | null>(null);
  const [dropHint, setDropHint] = useState<{ id: string; zone: 'before' | 'after' | 'into' } | null>(null);
  const { tabs, foot, more } = splitFoot(items, prefs.footTabs, prefs.footMore);
  // 条目当前位置：foot = 置顶在底部 / tab = 置顶为选项卡 / more = 已收起
  const where = new Map<string, 'foot' | 'tab' | 'more'>();
  for (const it of foot) where.set(it.id, 'foot');
  for (const it of tabs) where.set(it.id, 'tab');
  for (const it of more) where.set(it.id, 'more');

  const open = (item: FootItem) => {
    if (item.hash) onNavigate?.(item.hash);
  };

  const openMenu = (e: ReactMouseEvent<HTMLElement>, item: FootItem) => {
    e.preventDefault();
    e.stopPropagation();
    // 键盘（ContextMenu 键）触发的合成事件坐标是 (0,0)：退回行 rect，别把菜单甩到视口左上角
    const r = e.currentTarget.getBoundingClientRect();
    const atOrigin = e.clientX === 0 && e.clientY === 0;
    setMenu({
      x: atOrigin ? r.left + 8 : e.clientX,
      y: atOrigin ? r.top : e.clientY,
      items: [
        {
          label: '上移至选项卡',
          icon: 'expand',
          onClick: () => patchPrefs?.(promoteToTab(prefs, item.id)),
        },
        'sep' as const,
        {
          label: '移入更多',
          icon: 'archive',
          onClick: () => patchPrefs?.(moveToMore(prefs, item.id)),
        },
      ],
    });
  };

  // 「更多」面板：列出**全部**侧栏功能，点行 = 打开，行尾 PIN 开关切换置顶/收起。
  // 置顶 = 在底部行或搜索框下选项卡可见（实色）；收起 = 只在本面板可见（空心）。
  // 锚定走触发钮 rect 而非点击坐标——键盘 Enter/Space 的合成 click 坐标是 (0,0)。
  const openMorePanel = (e: ReactMouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    // 面板贴底部「更多」栏目，按**右缘**反算 x 并给固定宽：左缘锚定会让面板
    // 从侧栏里伸进主内容区。
    const width = 200;
    setMenu({
      x: Math.max(8, r.right - width),
      y: r.top - 6,
      placement: 'up',
      width,
      items: [
        { kind: 'heading' as const, label: '侧栏功能' },
        ...items.map((item) => {
          const pinned = (where.get(item.id) || 'foot') !== 'more';
          return {
            label: item.label,
            icon: item.icon,
            onClick: () => {
              if (item.hash) onNavigate?.(item.hash);
            },
            // 独立按钮放在行按钮之外（PopMenu 的 aside 槽）：可聚焦、可键盘触发，
            // 也避免 button 套 button。
            aside: (
              <button
                type="button"
                className={'pp-pin' + (pinned ? ' is-pinned' : '')}
                title={pinned ? `取消置顶「${item.label}」（收进「更多」）` : `置顶「${item.label}」（显示在侧栏）`}
                aria-label={pinned ? `取消置顶「${item.label}」` : `置顶「${item.label}」`}
                aria-pressed={pinned}
                onClick={() => {
                  patchPrefs?.(togglePinned(prefs, item.id));
                  setMenu(null);
                }}
              >
                <Icon name={pinned ? 'pin-filled' : 'pin'} size={15} />
              </button>
            ),
          };
        }),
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
  // #330：「更多」钮是落点——拖上来的条目直接收进更多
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
      <div className="sfoot-list">
        {foot.map((item) => (
          <button
            key={item.id}
            className={'trow' + (isFootActive(item, route) ? ' active' : '')}
            draggable
            data-drop={dropHint?.id === item.id ? dropHint.zone : undefined}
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
            <span className="grip" aria-hidden="true"><Icon name="grip" size={12} /></span>
          </button>
        ))}
      </div>
      {/* 左下角「更多」栏目（#254）：整行入口 + 拖拽落点 + 已收起计数；#360 设置入口在其右端。 */}
      <div className="sfoot-bar">
        <button
          type="button"
          className="sfoot-more"
          title="更多"
          aria-label="更多，侧栏功能列表"
          data-drop={dropHint?.id === MORE_DROP ? 'into' : undefined}
          onClick={openMorePanel}
          onDragOver={onMoreDragOver}
          onDragLeave={() => setDropHint(null)}
          onDrop={onMoreDrop}
        >
          <span className="gico"><Icon name="dots" size={14} /></span>
          <span className="nm">更多</span>
          {more.length ? <span className="cnt" title={`已收起 ${more.length} 项`}>{more.length}</span> : null}
        </button>
        {onSettings && (
          <button type="button" className="iconbtn" title="设置（浮动面板）" aria-label="设置" onClick={onSettings}>
            <Icon name="gear" size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
