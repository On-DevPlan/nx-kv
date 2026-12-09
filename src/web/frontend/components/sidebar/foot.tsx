// 侧栏底部 sfoot（#314 起家，#353 重排为「置顶条目 + 底部控制行」两层）：
// 上层 = 被置顶的功能条目（可拖拽排序，右键上移选项卡 / 移入更多）；
// 底层控制行 = namespace 切换（弹层朝上）+ 设置 + 「更多」图标钮——
// 更多面板列**全部**侧栏功能（不只已收起的），行尾按钮做置顶/收起切换，
// 被置顶（未收起）的才在上层或搜索框下选项卡可见；拖条目到「更多」钮 = 直接收起（#330）。
// #351：编辑态下线——常态即可拖拽排序。
import { useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Icon } from '../icons.jsx';
import NsPicker from './ns-picker.js';
import { zoneOf } from './drag.js';
import {
  demoteToFoot, isFootActive, moveToMore, promoteToTab, reorderIds, restoreFromMore, splitFoot,
} from './foot-model.js';
import type { FootItem } from './foot-model.js';
import type { MenuState } from './index.js';
import type { AppRoute, Prefs, SidebarNs, ShellApi } from '../../types.js';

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
  // ─── #353 namespace 切换与设置从顶部品牌行挪到这条控制行 ───
  namespaces?: SidebarNs[];
  focusNs?: string;
  onFocusNs: (focus: string) => void;
  onNewNs: () => void;
  onManage: () => void;
  onAddCurrent: () => void;
  onDropHere: (key: string) => void;
  shell?: ShellApi;
}

export default function SidebarFoot({
  route,
  onNavigate,
  prefs = {},
  patchPrefs,
  items,
  setMenu,
  namespaces,
  focusNs,
  onFocusNs,
  onNewNs,
  onManage,
  onAddCurrent,
  onDropHere,
  shell,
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

  // #353「更多」面板：列出**全部**侧栏功能，点行 = 打开，行尾按钮切换置顶/收起。
  // 置顶 = 未收起（底部行或搜索框下选项卡可见）；收起 = 只在本面板可见。
  // 锚定走触发钮 rect 而非点击坐标——键盘 Enter/Space 的合成 click 坐标是 (0,0)。
  const openMorePanel = (e: ReactMouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({
      x: r.left,
      y: r.top - 6,
      placement: 'up',
      items: [
        { kind: 'heading' as const, label: '侧栏功能（★ = 已置顶可见）' },
        ...items.map((item) => {
          const pos = where.get(item.id) || 'foot';
          return {
            label: item.label,
            icon: item.icon,
            trailing: pos === 'foot' ? '★' : pos === 'tab' ? '★ 选项卡' : undefined,
            onClick: () => {
              if (item.hash) onNavigate?.(item.hash);
            },
            hoverActions: pos === 'more' ? (
              <button
                type="button"
                title={`置顶「${item.label}」到侧栏底部`}
                aria-label={`置顶「${item.label}」到侧栏底部`}
                onClick={() => {
                  patchPrefs?.(restoreFromMore(prefs, item.id));
                  setMenu(null);
                }}
              >
                <Icon name="pin" size={13} />
              </button>
            ) : pos === 'tab' ? (
              <button
                type="button"
                title={`把「${item.label}」移回底部`}
                aria-label={`把「${item.label}」移回底部`}
                onClick={() => {
                  patchPrefs?.(demoteToFoot(prefs, item.id));
                  setMenu(null);
                }}
              >
                <Icon name="dock" size={13} />
              </button>
            ) : (
              <button
                type="button"
                title={`收起「${item.label}」（只留在「更多」面板）`}
                aria-label={`收起「${item.label}」（只留在「更多」面板）`}
                onClick={() => {
                  patchPrefs?.(moveToMore(prefs, item.id));
                  setMenu(null);
                }}
              >
                <Icon name="archive" size={13} />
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
            title={`${item.label}（拖拽排序 · 右键上移选项卡 / 收起）`}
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
      {/* #353 底部控制行：namespace 切换（弹层朝上）+ 设置 + 更多（全部功能/置顶面板） */}
      <div className="sfoot-bar">
        <NsPicker
          namespaces={namespaces}
          focusNs={focusNs}
          onFocus={onFocusNs}
          onNewNs={onNewNs}
          onManage={onManage}
          onAddCurrent={onAddCurrent}
          onDropHere={onDropHere}
          placement="up"
        />
        <button
          type="button"
          className="iconbtn"
          title="设置（浮动面板）"
          aria-label="设置"
          onClick={() => shell?.openSettings()}
        >
          <Icon name="gear" size={14} />
        </button>
        <button
          type="button"
          className="iconbtn sfoot-morebtn"
          title={`更多（全部 ${items.length} 项侧栏功能 · 拖条目到这里收起）`}
          aria-label="更多，侧栏功能列表"
          data-drop={dropHint?.id === MORE_DROP ? 'into' : undefined}
          onClick={openMorePanel}
          onDragOver={onMoreDragOver}
          onDragLeave={() => setDropHint(null)}
          onDrop={onMoreDrop}
        >
          <Icon name="dots" size={14} />
        </button>
      </div>
    </div>
  );
}
