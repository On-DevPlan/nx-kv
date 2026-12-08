// 可编排工具区（#139）：按 layout 渲染；隐藏项进「更多」；底部「编排工具区…」。
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { inMoreOf, metaOf, onBarOf } from './modules.js';
import { useToolActsLayout } from './use-layout.js';
import ToolActsLayoutPanel from './layout-panel.jsx';
import { Icon } from '../icons.jsx';
import './style.css';

/** 「更多」菜单里的上下文项（#334）：随当前视图出现的动作，不参与编排持久化。 */
export interface ToolActsContextItem {
  label: string;
  icon?: ReactNode;
  hint?: string;
  onPick: () => void;
}

/** ToolActsBar 入参：kind 决定模块表，其余是按 id 覆盖的渲染/动作/文案。 */
export interface ToolActsBarProps {
  kind: string;
  renderers?: Record<string, ((ctx: { open: boolean }) => ReactNode) | undefined>;
  /** 无自定义 render 时的点击（#250 起带上点击事件——组页「持续 get」要在点击处弹成员子菜单） */
  actions?: Record<string, ((e?: ReactMouseEvent<HTMLButtonElement>) => void) | undefined>;
  titles?: Record<string, string | undefined>;
  disabled?: Record<string, boolean | undefined>;
  /** 覆盖模块表 label（如「更多 (3)」） */
  labels?: Record<string, string | undefined>;
  /** #334：上下文动作钉在「更多」菜单顶部（如当前组的专属动作），避免出现第二个「更多」按钮 */
  contextItems?: Array<ToolActsContextItem | null | undefined | false>;
  /** 上下文项上方的小标题（缺省不渲染）——归属只有位置暗示时读不出是谁的动作 */
  contextLabel?: string;
  className?: string;
}

/**
 * @param {'dir'|'group'|'task'|'doc'|'repos'|'repos-row'|'repos-row-ref'} kind
 *   kind 决定模块表与「哪一份共享配置」（#216：dir/group 共用 topic，repos-row/-ref 共用一份）
 * @param {Record<string, (ctx:{open:boolean}) => import('react').ReactNode>} renderers
 * @param {Record<string, (e?) => void>} [actions] 无自定义 render 时的点击（e = 触发点击，可取坐标弹子菜单）
 * @param {Record<string, string>} [titles]
 * @param {Record<string, boolean>} [disabled]
 * @param {Record<string, string>} [labels] 覆盖模块表 label（如「更多 (3)」）
 * @param {Array<ToolActsContextItem | null | undefined | false>} [contextItems] 上下文动作，钉在「更多」菜单顶部
 * @param {string} [contextLabel] 上下文项上方的小标题
 * @param {string} [className]
 */
export default function ToolActsBar({
  kind,
  renderers = {},
  actions = {},
  titles = {},
  disabled = {},
  labels = {},
  contextItems = [],
  contextLabel = '',
  className = '',
}: ToolActsBarProps) {
  const { layout, setLayout } = useToolActsLayout(kind);
  const [moreOpen, setMoreOpen] = useState(false);
  const [morePos, setMorePos] = useState<{ top: number; right: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onDoc = (e: MouseEvent) => {
      // DOM 事件边界：mousedown 的 target 声明为 EventTarget，contains 需要 Node
      const t = e.target as Node;
      if (moreBtnRef.current?.contains(t)) return;
      if (moreMenuRef.current?.contains(t)) return;
      setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  const barItems = layout.filter((x) => onBarOf(kind, x));
  const moreItems = layout.filter((x) => inMoreOf(kind, x));
  const ctxItems = contextItems.filter((x): x is ToolActsContextItem => !!x);

  const labelOf = (id: string) => labels[id] || metaOf(kind, id).label || id;

  const renderDefaultBtn = (id: string, opts: { primary?: boolean } = {}) => {
    const m = metaOf(kind, id);
    return (
      <button
        key={id}
        type="button"
        className={opts.primary ? 'btn small primary' : 'btn small ghost'}
        title={titles[id] || labelOf(id)}
        disabled={!!disabled[id]}
        onClick={(e) => actions[id] && actions[id](e)}
      >
        {m.icon ? <Icon name={m.icon} /> : null}
        {labelOf(id)}
      </button>
    );
  };

  const renderOne = (id: string) => {
    if (id === 'more') {
      return (
        <button
          key="more"
          ref={moreBtnRef}
          type="button"
          className={'btn small ghost' + (moreOpen ? ' is-open' : '')}
          title={titles.more || '更多操作'}
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMorePos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
            setMoreOpen((v) => !v);
          }}
        >
          <Icon name="dots" />
          {labelOf('more')} ▾
        </button>
      );
    }
    const slot = renderers[id];
    if (slot) {
      return <span key={id} className="ta-slot">{slot({ open: moreOpen })}</span>;
    }
    return renderDefaultBtn(id, { primary: metaOf(kind, id).section === 'primary' });
  };

  return (
    <div className={'ta-bar' + (className ? ` ${className}` : '')}>
      {barItems.map((x) => renderOne(x.id))}

      {moreOpen && morePos && createPortal(
        <div
          ref={moreMenuRef}
          className="ta-more-menu"
          role="menu"
          style={{ top: morePos.top, right: morePos.right }}
        >
          {ctxItems.length > 0 ? (
            <div role="group" aria-label={contextLabel || undefined}>
              {contextLabel ? <div className="ta-more-label" role="presentation">{contextLabel}</div> : null}
              {ctxItems.map((x, i) => (
                <button
                  key={`${x.label}-${i}`}
                  type="button"
                  role="menuitem"
                  className="ta-more-it"
                  title={x.hint || x.label}
                  onClick={() => {
                    setMoreOpen(false);
                    x.onPick();
                  }}
                >
                  {x.icon ? <span className="ic">{x.icon}</span> : null}
                  {x.label}
                </button>
              ))}
            </div>
          ) : null}
          {ctxItems.length > 0 && moreItems.length > 0 && <div className="ta-more-sep" />}
          {moreItems.length === 0 && ctxItems.length === 0 && (
            <div className="ta-more-empty">没有收纳的工具——可在编排里把按钮收入更多</div>
          )}
          {moreItems.map((x) => {
            const m = metaOf(kind, x.id);
            return (
              <button
                key={x.id}
                type="button"
                role="menuitem"
                className="ta-more-it"
                disabled={!!disabled[x.id]}
                title={titles[x.id] || labelOf(x.id)}
                onClick={(e) => {
                  setMoreOpen(false);
                  const act = actions[x.id];
                  if (act) act(e);
                }}
              >
                {m.icon ? <Icon name={m.icon} /> : null}
                {labelOf(x.id)}
              </button>
            );
          })}
          <div className="ta-more-sep" />
          <button
            type="button"
            role="menuitem"
            className="ta-more-it ta-more-cfg"
            onClick={() => {
              setMoreOpen(false);
              setPanelOpen(true);
            }}
          >
            <Icon name="gear" />
            自定义工具栏…
          </button>
        </div>,
        document.body
      )}

      {panelOpen && createPortal(
        <div className="ta-panel-mask" onClick={() => setPanelOpen(false)}>
          <div className="ta-panel-wrap" onClick={(e) => e.stopPropagation()}>
            <ToolActsLayoutPanel
              kind={kind}
              layout={layout}
              setLayout={setLayout}
              onClose={() => setPanelOpen(false)}
            />
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
