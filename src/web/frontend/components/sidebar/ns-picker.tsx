// 命名空间切换器（#181）：「▦ 当前空间 ▾」按钮 → 弹出面板——顶部「筛选分组…」输入框、
// 每行图标 + 名称 + 计数 + 当前项高亮 ✓、底部「＋ 新建分组 / 管理命名空间…」。
// 拖拽到按钮即加入当前空间。
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../icons.jsx';
import { ACTIVE_KEY, ALL_TOPICS_KEY, RECENT_KEY, BUILTIN_NS, nsVisible } from './model.js';
import type { SidebarNs } from '../../types.js';

export interface NsPickerProps {
  namespaces?: SidebarNs[];
  focusNs?: string;
  onFocus: (focus: string) => void;
  onNewNs: () => void;
  onManage: () => void;
  onAddCurrent?: () => void;
  onDropHere?: (key: string) => void;
  /** #275：可见性偏好（内置视图 / 命名空间的 false 项不出现在下拉） */
  visiblePrefs?: Record<string, boolean>;
  /** #353 弹出方向：'up' = 朝上开（picker 挪到侧栏底部后，向下开会被视口截掉） */
  placement?: 'up' | 'down';
}

interface Item { key: string; label: string; count?: number; icon: string; builtin?: boolean }

export default function NsPicker({ namespaces = [], focusNs = '', onFocus, onNewNs, onManage, onAddCurrent, onDropHere, visiblePrefs, placement = 'down' }: NsPickerProps) {
  const list = Array.isArray(namespaces) ? namespaces : [];
  const effective = focusNs || list[0]?.id || '';
  const current = list.find((n) => n.id === effective);
  const label = BUILTIN_NS[effective] || current?.name || '全部 topic';
  const vis = { nsVisible: visiblePrefs } as any;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState<{ top?: number; bottom?: number; left: number }>({ left: 0 });
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const popRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const items = useMemo<Item[]>(() => [
    ...list.filter((n) => nsVisible(vis, n.id)).map((n) => ({ key: n.id, label: n.name, count: n.items.length, icon: 'board' })),
    ...[ALL_TOPICS_KEY, ACTIVE_KEY, RECENT_KEY]
      .filter((k) => nsVisible(vis, k))
      .map((k) => ({ key: k, label: BUILTIN_NS[k]!, icon: k === ALL_TOPICS_KEY ? 'list' : k === ACTIVE_KEY ? 'progress' : 'clock', builtin: true })),
  ], [list, visiblePrefs]);
  const shown = q.trim()
    ? items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase()))
    : items;

  const select = (key: string) => { onFocus(key); setOpen(false); setQ(''); };
  return (
    <span
      className='ns-picker'
      ref={rootRef}
      onDragOver={(e) => { if (onDropHere) e.preventDefault(); }}
      onDrop={(e) => {
        if (!onDropHere) return;
        e.preventDefault();
        const key = e.dataTransfer.getData('text/plain');
        if (key) onDropHere(key);
      }}
    >
      <button
        type='button'
        className={'ns-picker-btn' + (open ? ' is-open' : '')}
        title={`当前命名空间：${label}`}
        onClick={(e) => {
          if (!open) {
            const r = e.currentTarget.getBoundingClientRect();
            // #353 placement='up'：用 fixed bottom 锚按钮上缘，面板整体朝上生长
            setAt(placement === 'up'
              ? { bottom: window.innerHeight - r.top + 6, left: r.left }
              : { top: r.bottom + 6, left: r.left });
          }
          setOpen((v) => !v);
        }}
      >
        <Icon name='board' size={14} />
        <span className='ns-picker-label'>{label}</span>
        <Icon name='chevron' size={10} className='ns-picker-arrow' />
        {current && onAddCurrent ? (
          <span
            role='button'
            tabIndex={-1}
            className='ns-picker-add'
            title={`向「${label}」添加仓库或分组`}
            onClick={(e) => { e.stopPropagation(); onAddCurrent(); }}
          >
            <Icon name='plus' size={11} />
          </span>
        ) : null}
      </button>
      {open ? createPortal(
        <span className='ns-picker-pop' role='menu' ref={popRef}
          style={at.bottom !== undefined ? { bottom: at.bottom, left: at.left } : { top: at.top, left: at.left }}>
          <label className='ns-picker-search'>
            <Icon name='search' size={13} />
            <input
              value={q}
              placeholder='筛选分组…'
              autoFocus
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && shown.length) select(shown[0]!.key);
              }}
            />
          </label>
          <span className='ns-picker-list'>
            {shown.length ? shown.map((it) => (
              <button
                key={it.key}
                type='button'
                role='menuitem'
                className={'ns-picker-item' + (it.key === effective ? ' is-current' : '')}
                onClick={() => select(it.key)}
              >
                <Icon name={it.icon} size={13} />
                <span className='ns-picker-item-name'>{it.label}</span>
                {it.count !== undefined ? <span className='ns-picker-count'>{it.count}</span> : null}
                {it.key === effective ? <span className='ns-picker-check' aria-hidden>✓</span> : null}
              </button>
            )) : <span className='ns-picker-empty'>没有匹配的命名空间</span>}
          </span>
          <span className='ns-picker-foot'>
            <button type='button' onClick={() => { setOpen(false); onNewNs(); }}>＋ 新建分组</button>
            <button type='button' onClick={() => { setOpen(false); onManage(); }}>管理命名空间…</button>
          </span>
        </span>,
        document.body
      ) : null}
    </span>
  );
}
