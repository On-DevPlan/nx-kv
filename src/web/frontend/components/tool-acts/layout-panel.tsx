// 工具区编排面板（#141）：对齐 nx-ft UX——预览条可拖、行上/下半落点、「更多」卡片收纳；
// 点击只留给显隐。排序一律拖拽（#264），键盘兜底只有 Alt+↑↓（读屏/无鼠标场景）。
import { useRef, useState } from 'react';
import type {
  Dispatch,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  SetStateAction,
} from 'react';
import { defaultLayout, inMoreOf, metaOf, onBarOf } from './modules.js';
import type { LayoutItem } from './modules.js';
import { isLocked, moveModule, nudgeModule, setFlag } from './dnd.js';
import { Icon } from '../icons.jsx';

/** 编排面板入参（layout 是当前生效布局，保存才回写）。 */
export interface ToolActsLayoutPanelProps {
  kind: string;
  layout: LayoutItem[];
  setLayout: Dispatch<SetStateAction<LayoutItem[]>>;
  onClose: () => void;
  /** 面板标题（与入口同名：本页工具区 / 行内工具区；缺省「自定义工具栏」） */
  title?: string;
}

/** 列表落点：插到哪一项前/后。 */
interface ListHit {
  anchorId: string | null;
  after: boolean;
}

/** 拖拽中的源（判定只读它）。 */
interface DragSource {
  id: string;
  onBar: boolean;
}

export default function ToolActsLayoutPanel({ kind, layout, setLayout, onClose, title = '自定义工具栏' }: ToolActsLayoutPanelProps) {
  // 面板改副本；保存才回写（与 nx-ft 同口径）
  const [work, setWork] = useState<LayoutItem[]>(() => layout.map((x) => ({ ...x })));
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [srcId, setSrcId] = useState<string | null>(null);
  const dragRef = useRef<DragSource | null>(null); // 判定只读 ref，state 只用来画

  const barRows = work.filter((x) => onBarOf(kind, x));
  const moreRows = work.filter((x) => inMoreOf(kind, x));
  const movableBar = barRows.filter((x) => !isLocked(kind, x.id));

  const live = (): DragSource | null => {
    const s = dragRef.current;
    return s && !isLocked(kind, s.id) ? s : null;
  };
  const begin = (e: ReactDragEvent<HTMLElement>, item: LayoutItem) => {
    if (isLocked(kind, item.id)) return;
    dragRef.current = { id: item.id, onBar: onBarOf(kind, item) };
    setSrcId(item.id);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', item.id);
    }
  };
  const finish = () => {
    dragRef.current = null;
    setSrcId(null);
    setDropKey(null);
  };

  const dropAt = (s: DragSource, target: { anchorId?: string | null; after?: boolean; visible?: boolean }) => {
    setWork((w) => moveModule(kind, w, {
      ...target,
      id: s.id,
      // 从「更多」拖上工具栏 → 显式 visible:true
      visible: s.onBar === false ? true : target.visible,
    }));
  };

  // 列表落点：按行中点判前/后（间隙落容器也不误判成末位）
  const hitList = (e: ReactDragEvent<HTMLElement>): ListHit => {
    const y = e.clientY;
    for (const el of e.currentTarget.querySelectorAll('[data-row-id]')) {
      const r = el.getBoundingClientRect();
      // DOM 事件边界：querySelectorAll 返回 Element，data-row-id 只挂在 div 上
      const rowId = (el as HTMLElement).dataset.rowId ?? null;
      if (y < r.top) return { anchorId: rowId, after: false };
      if (y <= r.bottom) {
        return { anchorId: rowId, after: y > r.top + r.height / 2 };
      }
    }
    return { anchorId: null, after: false };
  };

  const overBar = (e: ReactDragEvent<HTMLDivElement>) => {
    const s = live();
    if (!s) return;
    e.preventDefault();
    const hit = hitList(e);
    setDropKey(!hit.anchorId ? 'zone:bar:end'
      : hit.anchorId === s.id ? null
      : `row:${hit.anchorId}:${hit.after ? 'after' : 'before'}`);
  };
  const dropBar = (e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const hit = hitList(e);
    const s = live();
    finish();
    if (s) dropAt(s, { anchorId: hit.anchorId, after: hit.after, visible: true });
  };
  const leaveBar = (e: ReactDragEvent<HTMLDivElement>) => {
    // DOM 事件边界：relatedTarget 声明为 EventTarget|null，contains 只要 Node
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDropKey((k) => (k && k.startsWith('zone:') ? null : k));
  };

  const overMore = (e: ReactDragEvent<HTMLDivElement>) => {
    const s = live();
    const m = s ? metaOf(kind, s.id) : {};
    if (!s || m.noHide || m.pinned || m.lockMore) return;
    e.preventDefault();
    setDropKey('menu');
  };
  const dropMore = (e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const s = live();
    finish();
    const m = s ? metaOf(kind, s.id) : {};
    if (s && !m.noHide && !m.pinned && !m.lockMore) {
      setWork((w) => setFlag(w, s.id, { visible: false }));
    }
  };
  const leaveMore = (e: ReactDragEvent<HTMLDivElement>) => {
    // DOM 事件边界：同上
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDropKey((k) => (k === 'menu' ? null : k));
  };

  const afterHitX = (e: ReactDragEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return (e.clientX - r.left) / (r.width || 1) > 0.5;
  };
  const overChip = (x: LayoutItem, e: ReactDragEvent<HTMLSpanElement>) => {
    const s = live();
    if (!s || s.id === x.id) return;
    e.preventDefault();
    setDropKey(`chip:${x.id}:${afterHitX(e) ? 'after' : 'before'}`);
  };
  const dropChip = (x: LayoutItem, e: ReactDragEvent<HTMLSpanElement>) => {
    const after = afterHitX(e);
    e.preventDefault();
    const s = live();
    finish();
    if (s) dropAt(s, { anchorId: x.id, after, visible: true });
  };

  const toggleVis = (id: string) => {
    const m = metaOf(kind, id);
    if (m.noHide || m.pinned || m.lockMore) return;
    setWork((w) => {
      const cur = w.find((m) => m.id === id);
      const nextVis = !(cur && onBarOf(kind, cur));
      return setFlag(w, id, { visible: nextVis });
    });
  };

  const nudge = (item: LayoutItem, dir: number) => setWork((w) => nudgeModule(kind, w, item.id, dir));
  const onRowKey = (item: LayoutItem, e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!e.altKey) return;
    if (e.key === 'ArrowUp') { e.preventDefault(); nudge(item, -1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(item, 1); }
  };

  const save = () => { setLayout(work); onClose(); };
  const reset = () => setWork(defaultLayout(kind));

  const rowCls = (item: LayoutItem, onBar: boolean) => {
    const hint = dropKey === `row:${item.id}:before` ? ' drop-before'
      : dropKey === `row:${item.id}:after` ? ' drop-after' : '';
    return [
      'tlp-row',
      onBar ? '' : 'off',
      isLocked(kind, item.id) ? 'lock' : '',
      srcId === item.id ? 'dragging' : '',
      hint,
    ].filter(Boolean).join(' ');
  };

  return (
    <div className="tlp-panel" role="dialog" aria-label={title}>
      <div className="tlp-head">
        <b>{title}</b>
        <span className="tlp-head-sub">拖动排序</span>
      </div>

      <div className="tlp-body">
        <div className="tlp-section tlp-span">
          <div className="tlp-section-label">预览（可直接拖动这里的按钮排序）</div>
          <div className="tlp-preview" role="list" data-testid="tlp-preview">
            {barRows.map((x) => {
              const m = metaOf(kind, x.id);
              const chipHint = dropKey === `chip:${x.id}:before` ? ' drop-before'
                : dropKey === `chip:${x.id}:after` ? ' drop-after' : '';
              return (
                <span
                  key={x.id}
                  className={[
                    'tlp-chip',
                    m.section === 'primary' ? 'primary' : '',
                    srcId === x.id ? 'dragging' : '',
                    chipHint,
                  ].filter(Boolean).join(' ')}
                  draggable={!isLocked(kind, x.id)}
                  role="listitem"
                  onDragStart={(e) => begin(e, x)}
                  onDragEnd={finish}
                  onDragOver={(e) => overChip(x, e)}
                  onDrop={(e) => dropChip(x, e)}
                >
                  {m.icon ? <Icon name={m.icon} size={12} /> : null}
                  {m.label || x.id}
                </span>
              );
            })}
          </div>
        </div>

        <div className="tlp-section">
          <div className="tlp-section-label">工具栏 · 拖进来即排序（行上/下半 = 前/后）</div>
          <div
            className={'tlp-list' + (dropKey === 'zone:bar:end' ? ' drop-on' : '')}
            role="list"
            onDragOver={overBar}
            onDragLeave={leaveBar}
            onDrop={dropBar}
          >
            {movableBar.length === 0 && barRows.every((x) => isLocked(kind, x.id)) ? (
              <div className="tlp-empty">空 —— 把「更多」里的项拖到这里</div>
            ) : null}
            {barRows.map((item) => {
              const m = metaOf(kind, item.id);
              return (
                <div
                  key={item.id}
                  className={rowCls(item, true)}
                  draggable={!isLocked(kind, item.id)}
                  data-row-id={item.id}
                  tabIndex={isLocked(kind, item.id) ? undefined : 0}
                  role="listitem"
                  aria-label={`${m.label || item.id}：拖动排序，Alt+上下换位`}
                  onKeyDown={(e) => onRowKey(item, e)}
                  onDragStart={(e) => begin(e, item)}
                  onDragEnd={finish}
                >
                  <span className="tlp-hnd" title={isLocked(kind, item.id) ? '锁定' : '拖动排序'}>
                    {isLocked(kind, item.id) ? '·' : '⋮⋮'}
                  </span>
                  <input
                    type="checkbox"
                    checked
                    disabled={!!m.noHide}
                    onChange={() => toggleVis(item.id)}
                    title={m.noHide ? '不可隐藏' : '收入「更多」'}
                  />
                  <span className="tlp-nm">
                    <span className="tlp-nm-ico">{m.icon ? <Icon name={m.icon} size={13} /> : null}</span>
                    {m.label || item.id}
                    {isLocked(kind, item.id) ? (
                      <span className="tlp-lock"><Icon name="lock" size={11} title="固定位：不可隐藏、不可拖走" /></span>
                    ) : null}
                    {m.pinned ? <span className="tlp-sub">固定位 · 不可拖走</span>
                      : m.noHide ? <span className="tlp-sub">固定显示</span> : null}
                    {m.pluginName ? <span className="tlp-sub">插件：{m.pluginName}</span> : null}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="tlp-section">
          <div className="tlp-section-label">更多菜单（拖到上方 = 显示到工具栏；拖回这里 = 收入更多）</div>
          <div
            className={'tlp-list tlp-menu' + (dropKey === 'menu' ? ' dropping' : '')}
            role="list"
            onDragOver={overMore}
            onDragLeave={leaveMore}
            onDrop={dropMore}
          >
            {moreRows.map((item) => {
              const m = metaOf(kind, item.id);
              const locked = isLocked(kind, item.id);
              const frozen = !!(m.noHide || m.lockMore);
              return (
                <div
                  key={item.id}
                  className={rowCls(item, false)}
                  draggable={!locked}
                  role="listitem"
                  onDragStart={(e) => begin(e, item)}
                  onDragEnd={finish}
                >
                  <span className="tlp-hnd" title={locked ? '锁定' : '拖到上方工具栏 = 显示'}>{locked ? '·' : '⋮⋮'}</span>
                  <input
                    type="checkbox"
                    checked={false}
                    disabled={frozen}
                    onChange={() => toggleVis(item.id)}
                    title={m.lockMore ? '危险动作固定在「更多」里' : m.noHide ? '不可隐藏' : '显示到工具栏'}
                  />
                  <span className="tlp-nm">
                    {m.icon ? <span className="tlp-nm-ico"><Icon name={m.icon} size={13} /></span> : null}
                    {m.label || item.id}
                    {locked ? (
                      <span className="tlp-lock"><Icon name="lock" size={11} title="固定位：不可上栏" /></span>
                    ) : null}
                    {m.lockMore ? <span className="tlp-sub">固定收在「更多」</span> : null}
                    {m.pluginName ? <span className="tlp-sub">插件：{m.pluginName}</span> : null}
                  </span>
                </div>
              );
            })}
            <div className="tlp-drop-hint" role="presentation">
              {dropKey === 'menu'
                ? '松手收入「更多」'
                : moreRows.length
                  ? '拖到上方工具栏'
                  : '把工具栏按钮拖到这里'}
            </div>
          </div>
        </div>
      </div>

      <div className="tlp-foot">
        <button type="button" className="btn ghost sm" onClick={reset}>恢复默认</button>
        <button type="button" className="btn ghost sm" onClick={onClose}>取消</button>
        <button type="button" className="btn sm primary" onClick={save}>保存</button>
      </div>
    </div>
  );
}
