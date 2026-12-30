// 可编排工具区（#139）：按 layout 渲染；隐藏项进「更多」；底部「编排工具区…」。
import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import type { PretaskContext } from '@nx-kv/plugin-sdk';
import { inMoreOf, metaOf, onBarOf } from './modules.js';
import { useToolActsLayout } from './use-layout.js';
import ToolActsLayoutPanel from './layout-panel.jsx';
import { Icon } from '../icons.jsx';
import { usePluginToolbar } from '../../plugin-host/toolbar.js';
import './style.css';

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
  /** 按实例隐藏的模块项：动作依赖运行时上下文（如 #375「移出本组」只在分组视图有意义），
   *  编排存储不受影响——别的实例 / 换了上下文照样渲染。 */
  hide?: Record<string, boolean | undefined>;
  /** 插件动作点击时传给插件的页面上下文（主题定位）。 */
  pluginCtx?: PretaskContext;
  /** 「更多」菜单首行的作用域说明（如「全局 · 不随分组变化」「行内操作 · 仓库名」） */
  moreHeading?: string;
  className?: string;
}

/** 「更多」容器 / 编排入口的文案：三层动作各自有名（#383，页头 管理 ▾ / 组条 本组 ▾ / 行内 ⋯）。 */
interface MenuCopy {
  /** 菜单底部编排入口文案 */
  entry: string;
  /** 编排面板标题（与入口同名） */
  panel: string;
  /** 菜单首行说明（调用方 moreHeading 缺省时用它） */
  head: string;
  icon: string;
}
const SCOPE_MENU: Record<string, MenuCopy> = {
  repos: { entry: '编排本页工具区…', panel: '本页工具区', head: '全局 · 不随分组变化', icon: 'sliders' },
  'repos-row': { entry: '编排行内工具区…', panel: '行内工具区', head: '', icon: 'sliders' },
  'repos-row-ref': { entry: '编排行内工具区…', panel: '行内工具区', head: '', icon: 'sliders' },
};
const DEFAULT_MENU: MenuCopy = { entry: '自定义工具栏…', panel: '自定义工具栏', head: '', icon: 'gear' };

/**
 * @param {'dir'|'group'|'task'|'doc'|'repos'|'repos-row'|'repos-row-ref'} kind
 *   kind 决定模块表与「哪一份共享配置」（#216：dir/group 共用 topic，repos-row/-ref 共用一份）
 * @param {Record<string, (ctx:{open:boolean}) => import('react').ReactNode>} renderers
 * @param {Record<string, (e?) => void>} [actions] 无自定义 render 时的点击（e = 触发点击，可取坐标弹子菜单）
 * @param {Record<string, string>} [titles]
 * @param {Record<string, boolean>} [disabled]
 * @param {Record<string, string>} [labels] 覆盖模块表 label（如「更多 (3)」）
 * @param {string} [className]
 */
export default function ToolActsBar({
  kind,
  renderers = {},
  actions = {},
  titles = {},
  disabled = {},
  labels = {},
  hide = {},
  pluginCtx,
  moreHeading,
  className = '',
}: ToolActsBarProps) {
  const { layout, setLayout } = useToolActsLayout(kind);
  const menu = SCOPE_MENU[kind] || DEFAULT_MENU;
  const headLine = moreHeading !== undefined ? moreHeading : menu.head;
  const rowScope = kind === 'repos-row' || kind === 'repos-row-ref';
  const [moreOpen, setMoreOpen] = useState(false);
  const [morePos, setMorePos] = useState<{ top: number; right: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  // 插件贡献的动作：与宿主模块同一张表（编排面板里可见可拖），点击走插件自己的 rpc。
  const plugin = usePluginToolbar(pluginCtx);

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

  const barItems = layout.filter((x) => !hide[x.id] && onBarOf(kind, x));
  const moreItems = layout.filter((x) => !hide[x.id] && inMoreOf(kind, x));

  const labelOf = (id: string) => labels[id] || metaOf(kind, id).label || id;
  /** 插件贡献的动作（模块项带 pluginId）。 */
  const isPluginItem = (id: string) => !!metaOf(kind, id).pluginId;
  /** 提示文案：宿主给的 titles 优先，插件动作用自己的 description。 */
  const titleOf = (id: string) => titles[id] || metaOf(kind, id).description || labelOf(id);
  /** 点击：插件动作走插件自己的 rpc，宿主动作走页面给的 handler。 */
  const runItem = (id: string, e?: ReactMouseEvent<HTMLButtonElement>) => {
    if (isPluginItem(id)) {
      plugin.run(id);
      return;
    }
    const act = actions[id];
    if (act) act(e);
  };

  const renderDefaultBtn = (id: string, opts: { primary?: boolean } = {}) => {
    const m = metaOf(kind, id);
    return (
      <button
        key={id}
        type="button"
        className={opts.primary ? 'btn small primary' : 'btn small ghost'}
        title={titleOf(id)}
        disabled={!!disabled[id]}
        onClick={(e) => runItem(id, e)}
      >
        {m.icon ? <Icon name={m.icon} /> : null}
        {labelOf(id)}
      </button>
    );
  };

  const renderOne = (id: string) => {
    if (id === 'more') {
      const mm = metaOf(kind, id);
      const iconOnly = !!mm.iconOnly;
      const tip = titles.more || '更多操作';
      return (
        <button
          key="more"
          ref={moreBtnRef}
          type="button"
          className={'btn small ghost' + (iconOnly ? ' ta-more-ico' : '') + (moreOpen ? ' is-open' : '')}
          title={tip}
          aria-label={iconOnly ? tip : undefined}
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMorePos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
            setMoreOpen((v) => !v);
          }}
        >
          <Icon name={mm.icon || 'dots'} />
          {iconOnly ? null : `${labelOf('more')} ▾`}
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
          {headLine ? <div className="ta-more-head">{headLine}</div> : null}
          {moreItems.length === 0 && (
            <div className="ta-more-empty">没有收纳的工具</div>
          )}
          {moreItems.map((x, i) => {
            const m = metaOf(kind, x.id);
            const prev = i > 0 ? metaOf(kind, moreItems[i - 1]!.id) : null;
            // 分段：插件动作与宿主项之间 / 危险项（如删除）之前各一条分隔线
            const sep = !!prev && ((isPluginItem(x.id) && !prev.pluginId) || (!!m.danger && !prev.danger));
            return (
              <Fragment key={x.id}>
                {sep ? <div className="ta-more-sep" /> : null}
                <button
                  type="button"
                  role="menuitem"
                  className={'ta-more-it' + (m.danger ? ' danger' : '')}
                  disabled={!!disabled[x.id]}
                  title={titleOf(x.id)}
                  onClick={(e) => {
                    setMoreOpen(false);
                    runItem(x.id, e);
                  }}
                >
                  {m.icon ? <Icon name={m.icon} /> : null}
                  {labelOf(x.id)}
                </button>
              </Fragment>
            );
          })}
          <div className="ta-more-sep" />
          {rowScope ? <div className="ta-more-head">固定位 编辑 · 打开 · ⋯</div> : null}
          <button
            type="button"
            role="menuitem"
            className="ta-more-it ta-more-cfg"
            onClick={() => {
              setMoreOpen(false);
              setPanelOpen(true);
            }}
          >
            <Icon name={menu.icon} />
            {menu.entry}
          </button>
        </div>,
        document.body
      )}

      {panelOpen && createPortal(
        <div className="ta-panel-mask" onClick={() => setPanelOpen(false)}>
          <div className="ta-panel-wrap" onClick={(e) => e.stopPropagation()}>
            <ToolActsLayoutPanel
              kind={kind}
              title={menu.panel}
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
