// 侧栏作为**工作区面板**：它可拖拽、可拆分、可拖出成浮窗（与 nx-sk 同一套模型）。
//
// 两态（见 side-state.js）：expanded 展开 / collapsed icon 按钮轨。宽度拖拽用**原生 splitter
// 的那条线**：pointerdown 被拦下（库默认拖拽不启动），接到自定义手感——
//   展开态：>200px 跟手；166~200 吸附带**锁死 200**（先固定）；<166 实时切 icon 轨（再消失）
//   icon 轨：右缘右拖 >120px → 实时展开到 max(200, raw)；未过线保持
// 200px 下限只由这套手感保证；weight 缺省值仅在按钮点击的程序化切换时落。
// px ↔ weight 换算在拖拽开始取一次：拖拽只改行内分配、行宽不变，比例恒定。
//
// ⚠️ 0.11 用 portal 渲染 tab 内容（layout_moveables_home）：侧栏 host 的祖先里**没有
// tabset**（左侧 tabset_container 是空壳），所以一切「DOM 邻接」判断都不可靠——
// 与侧栏 splitter 的关联一律用**视口几何**（splitter 贴着 host 右缘 ±8px）判定。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Model } from 'flexlayout-react';
import { Icon } from '../icons.jsx';
import { useApp } from '../../app-context.jsx';
import { saveModel, setTabsetAttrs, tabsetOfComponent, tabsetWeight } from '../../workspace.js';
import { classifySideState, sideStateAttrs } from './side-state.js';
import type { SideState } from './side-state.js';
import { usePluginSidebar } from '../../plugin-host/registry.js';
import Sidebar from './index.jsx';

const MIN_PX = 200;    // 展开态刚性下限（= 吸附带的上缘）
const DETENT_PX = 166; // 吸附带下缘：越过才收起（200 - 34 阻尼行程，未突破松手即回弹 200）
const REOPEN_PX = 120; // icon 轨拖出：越过即展开

/** FlexLayout tabset 节点里我们用到的那点面子集（库的 Node 类型没声明 getWeight/getAttributes）。 */
interface WeightedNode {
  getWeight?: () => number;
  getAttributes?: () => Record<string, unknown>;
}

/** 一次拖拽的会话。像素目标→weight 用「每帧自校正」：读当前渲染宽，把 weight 按
 *  目标/当前 比例缩放——不预存换算基准（portal 渲染下 host 宽与 weight 布局宽有
 *  常数偏差，预存基准会把吸附点带偏 5% 左右）。startPx 只是 raw 的参考起点。 */
interface DragSession {
  startX: number;
  startPx: number;
  from: SideState;
  tsId: string;
}

/** 拖拽阶段（驱动提示气泡与 splitter 线色）：idle 无拖拽。 */
type DragPhase = 'idle' | 'free' | 'detent' | 'cross' | 'hold' | 'reopen';

/** 拖拽期间给 splitter 线的配色类（shell.css），null = 恢复库默认色。 */
type SpLine = 'nx-sp-drag' | 'nx-sp-detent' | 'nx-sp-cross' | null;

// 首屏判定：布局存的是哪一档，第一帧就该是哪一态。weight 用比例读，与像素无关。
function initialSideState(model: Model | null | undefined): SideState {
  const tsId = model && tabsetOfComponent(model, 'sidebar');
  if (!tsId) return 'expanded';
  // flexlayout 边界：库的 Node 类型没有 weight 读取面，按实际用到的子集收窄
  const ts = (model.getNodeById ? model.getNodeById(tsId) : null) as WeightedNode | null;
  const weight = ts ? (typeof ts.getWeight === 'function' ? ts.getWeight() : Number(ts.getAttributes?.()?.weight) || 0) : 0;
  return classifySideState(weight);
}

export default function SidebarPanel() {
  const app = useApp();
  const { model } = app;
  const pluginEntries = usePluginSidebar();
  const [state, setState] = useState<SideState>(() => initialSideState(model));
  const [dragPhase, setDragPhase] = useState<DragPhase>('idle');
  const hostRef = useRef<HTMLDivElement | null>(null);
  const attachHost = useCallback((el: HTMLDivElement | null) => { hostRef.current = el; }, []);

  const stateRef = useRef(state);
  stateRef.current = state;
  const dragRef = useRef<DragSession | null>(null);
  const draggingRef = useRef(false); // 拖拽中 weight 已手写，翻转 effect 别用缺省值冲掉
  const splitterRef = useRef<HTMLElement | null>(null);

  const setSidebarState = useCallback((next: SideState) => {
    if (!model) return;
    const tsId = tabsetOfComponent(model, 'sidebar');
    if (tsId) setTabsetAttrs(model, tsId, sideStateAttrs(next));
  }, [model]);

  // 点击收起/展开（按钮路径）：直接翻状态，落缺省 weight（进布局，刷新保持）
  const program = useCallback((next: SideState) => {
    setSidebarState(next);
    setState(next);
  }, [setSidebarState]);
  const collapse = useCallback(() => program('collapsed'), [program]);
  const expand = useCallback(() => program('expanded'), [program]);

  // 侧栏的 splitter：贴着 host 右缘（±8px）且纵向有交集的那条。portal 渲染下
  // DOM 邻接不可靠，只有几何恒成立；窗口 resize 后重算一次即可。
  const findSideSplitter = useCallback((): HTMLElement | null => {
    const host = hostRef.current;
    if (!host) return null;
    const hr = host.getBoundingClientRect();
    let best: HTMLElement | null = null;
    let bestDx = 8;
    document.querySelectorAll<HTMLElement>('.flexlayout__splitter').forEach((sp) => {
      const r = sp.getBoundingClientRect();
      const dx = Math.abs(r.left - hr.right);
      if (dx < bestDx && r.top < hr.bottom && r.bottom > hr.top) { bestDx = dx; best = sp; }
    });
    return best;
  }, []);

  const spLine = useCallback((cls: SpLine) => {
    const sp = splitterRef.current;
    if (!sp) return;
    sp.classList.remove('nx-sp-drag', 'nx-sp-detent', 'nx-sp-cross');
    if (cls) sp.classList.add(cls);
  }, []);

  const beginDrag = useCallback((clientX: number) => {
    if (!model || !hostRef.current) return;
    const tsId = tabsetOfComponent(model, 'sidebar');
    if (!tsId) return;
    splitterRef.current = findSideSplitter();
    const px = hostRef.current.getBoundingClientRect().width;
    dragRef.current = { startX: clientX, startPx: px, from: stateRef.current, tsId };
    draggingRef.current = true;
    document.body.style.cursor = 'col-resize';
    setDragPhase(stateRef.current === 'expanded' ? 'free' : 'hold');
    spLine('nx-sp-drag');
  }, [model, findSideSplitter, spLine]);

  // grip 热区（侧栏右缘内侧，无可见线——唯一拖拽线是原生 splitter）
  const onGripDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    beginDrag(e.clientX);
  }, [beginDrag]);

  // capture 阶段拦下侧栏 splitter 的 pointerdown：库拖拽收不到事件，改走本组件手感。
  // 判定用几何（splitter 贴 host 右缘），因为 portal 渲染下没有稳定的 DOM 邻接关系。
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const sp = (e.target as HTMLElement | null)?.closest?.('.flexlayout__splitter');
      if (!sp) return;
      const host = hostRef.current;
      if (!host) return;
      const hr = host.getBoundingClientRect();
      const r = (sp as HTMLElement).getBoundingClientRect();
      if (Math.abs(r.left - hr.right) > 8 || r.top > hr.bottom || r.bottom < hr.top) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      beginDrag(e.clientX);
    };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [beginDrag]);

  // move/up 挂 window（effect 常驻，dragRef 空时 no-op）：展开/rail 两分支是不同的 div，
  // 拖拽中跨分支会重挂 host——window 监听不受影响；splitter DOM 由库渲染，位置随布局走。
  useEffect(() => {
    if (!model) return undefined;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      // 目标像素 → weight：读当前渲染宽做比例缩放（逐帧收敛，见 DragSession 注释）
      const adjust = (targetPx: number) => {
        const host = hostRef.current;
        const w = tabsetWeight(model, d.tsId);
        if (!host || !w || w <= 0) return;
        const cur = host.getBoundingClientRect().width;
        if (cur <= 0) return;
        setTabsetAttrs(model, d.tsId, { weight: (w * targetPx) / cur, enableTabStrip: false });
      };
      if (d.from === 'expanded') {
        const raw = d.startPx + (e.clientX - d.startX);
        if (raw >= MIN_PX) {
          adjust(raw);
          if (stateRef.current !== 'expanded') setState('expanded');
          setDragPhase('free');
          spLine(null);
        } else if (raw >= DETENT_PX) {
          adjust(MIN_PX); // 吸附：锁死 200
          if (stateRef.current !== 'expanded') setState('expanded');
          setDragPhase('detent');
          spLine('nx-sp-detent');
        } else {
          setTabsetAttrs(model, d.tsId, sideStateAttrs('collapsed'));
          if (stateRef.current !== 'collapsed') setState('collapsed');
          setDragPhase('cross');
          spLine('nx-sp-cross');
        }
      } else {
        const raw = d.startPx + (e.clientX - d.startX);
        if (raw >= REOPEN_PX) {
          adjust(Math.max(MIN_PX, raw));
          if (stateRef.current !== 'expanded') setState('expanded');
          setDragPhase('reopen');
          spLine('nx-sp-drag');
        } else {
          setTabsetAttrs(model, d.tsId, sideStateAttrs('collapsed'));
          if (stateRef.current !== 'collapsed') setState('collapsed');
          setDragPhase('hold');
          spLine(null);
        }
      }
    };
    const up = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      draggingRef.current = false;
      document.body.style.cursor = '';
      setDragPhase('idle');
      spLine(null);
      splitterRef.current = null;
      saveModel(model); // 拖拽全程只在这里落盘一次
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [model, spLine]);

  // 状态翻转统一在这里落模型（按钮路径）；拖拽路径已手写 weight，跳过防冲掉。
  const prev = useRef<SideState | null>(null);
  useEffect(() => {
    if (prev.current === null) { prev.current = state; return; }
    if (prev.current === state) return;
    prev.current = state;
    if (draggingRef.current) return;
    setSidebarState(state);
  }, [state, setSidebarState]);

  if (state === 'collapsed') {
    return (
      <div ref={attachHost} className="nx-rail-host">
        <button className="nx-rail" title="展开目录" aria-label="展开目录" onClick={expand}>
          <span className="nx-rail-btn" aria-hidden>»</span>
          <span className="nx-rail-label">目录</span>
        </button>
        {/* 轨底图标列：插件入口 + 仓库管理 + 设置，纯图标（名称走 title），与展开态 sfoot 同源 */}
        <div className="nx-rail-acts">
          {pluginEntries.map(({ pluginId, entry, icon }) => (
            <button
              key={`${pluginId}:${entry.id}`}
              className={'nx-rail-act' + (app.route?.pluginId === pluginId && app.route?.pageId === entry.page ? ' active' : '')}
              title={entry.label} aria-label={entry.label}
              onClick={() => app.onNavigate?.(`#/plugin/${encodeURIComponent(pluginId)}/${encodeURIComponent(entry.page)}`)}
            >
              <Icon name={icon || 'list'} size={15} />
            </button>
          ))}
          <button
            className={'nx-rail-act' + (app.route?.view === 'repos' ? ' active' : '')}
            title="仓库管理" aria-label="仓库管理"
            onClick={() => app.onNavigate?.('#/repos')}
          >
            <Icon name="repo" size={15} />
          </button>
          <button
            className="nx-rail-act" title="设置（浮动面板）" aria-label="设置"
            onClick={() => app.shell?.openSettings()}
          >
            <Icon name="gear" size={15} />
          </button>
        </div>
        <div
          className="nx-side-grip"
          onPointerDown={onGripDown}
          role="separator" aria-orientation="vertical" aria-label="拖拽展开目录"
        />
        {dragPhase === 'cross' && <div className="nx-side-tip danger">松手收起为 icon 轨</div>}
      </div>
    );
  }

  return (
    <div ref={attachHost} className="nx-side-host">
      <Sidebar
        repos={app.repoData ? app.repoData.repos : []}
        boards={app.repoData ? app.repoData.boards : []}
        topics={app.rows || []}
        route={app.route}
        onNavigate={app.onNavigate}
        refreshLocal={app.refreshLocal}
        refreshRepos={app.refreshRepos}
        prefs={app.prefs}
        patchPrefs={app.patchPrefs}
        onCollapse={collapse}
        shell={app.shell}
      />
      <div
        className="nx-side-grip"
        onPointerDown={onGripDown}
        role="separator" aria-orientation="vertical" aria-label="拖拽调整目录宽度"
      />
      {dragPhase === 'detent' && <div className="nx-side-tip warn">已固定 200px · 继续左拖收起</div>}
      {dragPhase === 'reopen' && <div className="nx-side-tip">松手完成展开</div>}
    </div>
  );
}
