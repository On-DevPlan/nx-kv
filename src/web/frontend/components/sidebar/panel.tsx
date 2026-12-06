// 侧栏作为**工作区面板**：它可拖拽、可拆分、可拖出成浮窗（与 nx-sk 同一套模型）。
//
// 三态（见 side-state.ts）：expanded 展开 / collapsed icon 按钮轨 / hidden 完全隐藏。
// 宽度拖拽用**原生 splitter 的那条线**：pointerdown 被拦下（库默认拖拽不启动），接到自定义手感——
//   展开态：>200px 跟手；166~200 吸附带**锁死 200**（先固定）；<166 实时切 icon 轨；
//           再往左拖过 HIDE_PX → 完全隐藏
//   icon 轨：右缘右拖 >120px → 实时展开到 max(200, raw)；左拖过 HIDE_PX → 完全隐藏
//   隐藏态：tabset 宽 0、不吃拖拽；左缘热区 hover 浮出圆角面板（盖在内容之上），移开自动收起
// 200px 下限只由这套手感保证；weight 缺省值仅在按钮点击的程序化切换时落。
// px ↔ weight 换算在拖拽开始取一次：拖拽只改行内分配、行宽不变，比例恒定。
//
// ⚠️ 0.11 用 portal 渲染 tab 内容（layout_moveables_home）：侧栏 host 的祖先里**没有
// tabset**（左侧 tabset_container 是空壳），所以一切「DOM 邻接」判断都不可靠——
// 与侧栏 splitter 的关联一律用**视口几何**（splitter 贴着 host 右缘 ±8px）判定。
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Model } from 'flexlayout-react';
import { Icon } from '../icons.jsx';
import { useApp } from '../../app-context.jsx';
import { pruneBlankTabsets, saveModel, setTabsetAttrs, suspendLayoutPersist, resumeLayoutPersist, tabsetOfComponent, tabsetWeight } from '../../workspace.js';
import { classifySideState, sideStateAttrs } from './side-state.js';
import type { SideState } from './side-state.js';
import { usePluginSidebar } from '../../plugin-host/registry.js';
import Sidebar from './index.jsx';

const MIN_PX = 200;    // 展开态刚性下限（= 吸附带的上缘）
const DETENT_PX = 166; // 吸附带下缘：越过才收起（200 - 34 阻尼行程，未突破松手即回弹 200）
const REOPEN_PX = 120; // icon 轨拖出：越过即展开
const HIDE_PX = 24;    // 再往左拖过这条线 → 完全隐藏
const FLOAT_CLOSE_MS = 180; // 鼠标移出浮出面板后的收起宽限（跨过面板与热区之间的缝）
const HOT_PX = 10;     // 隐藏态：屏幕左缘这条宽度内 hover → 浮出目录面板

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
  const [floatOpen, setFloatOpen] = useState(false); // 隐藏态：左缘 hover 浮出的圆角面板
  const hostRef = useRef<HTMLDivElement | null>(null);
  const attachHost = useCallback((el: HTMLDivElement | null) => { hostRef.current = el; }, []);

  const stateRef = useRef(state);
  stateRef.current = state;
  const dragRef = useRef<DragSession | null>(null);
  const draggingRef = useRef(false); // 拖拽中 weight 已手写，翻转 effect 别用缺省值冲掉
  const splitterRef = useRef<HTMLElement | null>(null);
  const floatElRef = useRef<HTMLDivElement | null>(null);
  const floatTimerRef = useRef<number | null>(null);
  const floatOpenRef = useRef(false);
  floatOpenRef.current = floatOpen;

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
  const hide = useCallback(() => program('hidden'), [program]);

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
    const from = stateRef.current;
    if (from === 'hidden') {
      // 隐藏态没有可量的起点宽（host 宽 0）：先落回 icon 轨再拖，与 rail 起拖共用一段手感。
      // 顺手关掉浮出面板——左缘按下意味着用户要的是拖拽，不是 hover 唤出。
      setTabsetAttrs(model, tsId, sideStateAttrs('collapsed'));
      setState('collapsed');
      setFloatOpen(false);
    }
    const px = hostRef.current.getBoundingClientRect().width;
    dragRef.current = { startX: clientX, startPx: px, from: from === 'hidden' ? 'collapsed' : from, tsId };
    draggingRef.current = true;
    suspendLayoutPersist(); // 拖拽中每次 doAction 都不剪枝不落盘；pointerup 显式补一次
    document.body.style.cursor = 'col-resize';
    setDragPhase(from === 'expanded' ? 'free' : 'hold');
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
  // pointermove 走 rAF 节流：每帧只取最后一次事件坐标处理一次（慢机器事件积压是
  // 「拖不动」主因之一），坐标读改写全在帧内完成，不再逐事件打满主线程。
  useEffect(() => {
    if (!model) return undefined;
    let raf = 0;
    let pendingX: number | null = null;
    const applyMove = (clientX: number) => {
      const d = dragRef.current;
      if (!d) return;
      // 目标像素 → weight：读当前渲染宽做比例缩放（逐帧收敛，见 DragSession 注释）
      const adjust = (targetPx: number) => {
        const host = hostRef.current;
        const w = tabsetWeight(model, d.tsId);
        if (!host || !w || w <= 0) return;
        const cur = host.getBoundingClientRect().width;
        if (cur <= 0) return;
        const next = (w * targetPx) / cur;
        // 收敛阈值：目标与当前差 <1.5px 就不再写。写 weight 会触发 FlexLayout 整树
        // 重渲染 + 兄弟 tabset weight 归一化，归一化又轻微挪动本栏渲染宽——0.2% 级
        // 旧阈值在 1.25 倍 DPI 取整 + 归一化反馈下永远收不了敛，逐帧全工作区重渲染，
        // 拖拽时整块「闪」（实测：主线程零长任务、143fps 满帧仍闪，瓶颈在渲染不在算）。
        // 1.5px 的定位误差肉眼不可见。
        if (Math.abs(next - w) < (1.5 * w) / cur) return;
        setTabsetAttrs(model, d.tsId, { weight: next, enableTabStrip: false });
      };
      if (d.from === 'expanded') {
        const raw = d.startPx + (clientX - d.startX);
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
        } else if (raw >= HIDE_PX) {
          setTabsetAttrs(model, d.tsId, sideStateAttrs('collapsed'));
          if (stateRef.current !== 'collapsed') setState('collapsed');
          setDragPhase('cross');
          spLine('nx-sp-cross');
        } else {
          setTabsetAttrs(model, d.tsId, sideStateAttrs('hidden'));
          if (stateRef.current !== 'hidden') setState('hidden');
          setDragPhase('cross');
          spLine(null);
        }
      } else {
        const raw = d.startPx + (clientX - d.startX);
        if (raw >= REOPEN_PX) {
          adjust(Math.max(MIN_PX, raw));
          if (stateRef.current !== 'expanded') setState('expanded');
          setDragPhase('reopen');
          spLine('nx-sp-drag');
        } else if (raw >= HIDE_PX) {
          setTabsetAttrs(model, d.tsId, sideStateAttrs('collapsed'));
          if (stateRef.current !== 'collapsed') setState('collapsed');
          setDragPhase('hold');
          spLine(null);
        } else {
          setTabsetAttrs(model, d.tsId, sideStateAttrs('hidden'));
          if (stateRef.current !== 'hidden') setState('hidden');
          setDragPhase('cross');
          spLine(null);
        }
      }
    };
    const move = (e: PointerEvent) => {
      if (!dragRef.current) return;
      pendingX = e.clientX;
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const x = pendingX;
        pendingX = null;
        if (x !== null) applyMove(x);
      });
    };
    const up = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      draggingRef.current = false;
      resumeLayoutPersist();
      document.body.style.cursor = '';
      setDragPhase('idle');
      spLine(null);
      splitterRef.current = null;
      pruneBlankTabsets(model); // 拖拽中闸门挡掉了剪枝，收尾补一次（拖拽不会产生空壳，防御性）
      saveModel(model); // 拖拽全程只在这里落盘一次
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (raf) window.cancelAnimationFrame(raf);
      // effect 重挂/卸载时拖拽还在进行（如 model 换新）：摘闸+复位，别把闸漏挂
      if (dragRef.current) {
        dragRef.current = null;
        draggingRef.current = false;
        resumeLayoutPersist();
        document.body.style.cursor = '';
      }
    };
  }, [model, spLine]);

  // 隐藏态：屏幕左缘热区。不用实体热区元素（会挡住内容最左缘的点击），挂 window
  // mousemove 按坐标判：x ≤ HOT_PX 或指针在浮出面板内 → 保持浮出；离开则宽限后收起。
  useEffect(() => {
    if (state !== 'hidden') {
      setFloatOpen(false);
      return undefined;
    }
    const move = (e: MouseEvent) => {
      if (draggingRef.current) return;
      const el = floatElRef.current;
      const r = el ? el.getBoundingClientRect() : null;
      const inFloat = !!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (e.clientX <= HOT_PX || inFloat) {
        if (floatTimerRef.current !== null) {
          window.clearTimeout(floatTimerRef.current);
          floatTimerRef.current = null;
        }
        if (!floatOpenRef.current) setFloatOpen(true);
      } else if (floatTimerRef.current === null) {
        floatTimerRef.current = window.setTimeout(() => {
          floatTimerRef.current = null;
          setFloatOpen(false);
        }, FLOAT_CLOSE_MS);
      }
    };
    window.addEventListener('mousemove', move);
    return () => {
      window.removeEventListener('mousemove', move);
      if (floatTimerRef.current !== null) {
        window.clearTimeout(floatTimerRef.current);
        floatTimerRef.current = null;
      }
    };
  }, [state]);

  // 隐藏态把侧栏那条 splitter 染透明：布局里它还在（右拖它 = 从隐藏态拖出的把手），
  // 但 8px 色条会让「完全看不到侧边栏」露馅。类挂在元素上，离开隐藏态由 cleanup 摘掉。
  useEffect(() => {
    if (state !== 'hidden') return undefined;
    const sp = findSideSplitter();
    sp?.classList.add('nx-sp-ghost');
    return () => { sp?.classList.remove('nx-sp-ghost'); };
  }, [state, findSideSplitter]);

  // 状态翻转统一在这里落模型（按钮路径）；拖拽路径已手写 weight，跳过防冲掉。
  const prev = useRef<SideState | null>(null);
  useEffect(() => {
    if (prev.current === null) { prev.current = state; return; }
    if (prev.current === state) return;
    prev.current = state;
    if (draggingRef.current) return;
    setSidebarState(state);
  }, [state, setSidebarState]);

  // 展开态宿主与浮出面板共用同一份侧栏元素，三态直达按钮按宿主给（#323）：
  // 展开态 → onHide（一键隐藏，不必先收起）；浮出面板 → onExpand（一键展开，不必先收起）；
  // onCollapse（收起回 icon 轨）两处都有。onNavigate 里顺手关浮出（导航后面板不必再留）
  const sidebarEl = (extra: { onHide?: () => void; onExpand?: () => void }) => (
    <Sidebar
      repos={app.repoData ? app.repoData.repos : []}
      boards={app.repoData ? app.repoData.boards : []}
      topics={app.rows || []}
      route={app.route}
      onNavigate={(hash: string) => { app.onNavigate?.(hash); setFloatOpen(false); }}
      refreshLocal={app.refreshLocal}
      refreshRepos={app.refreshRepos}
      prefs={app.prefs}
      patchPrefs={app.patchPrefs}
      onCollapse={collapse}
      shell={app.shell}
      {...extra}
    />
  );

  // 第三形态：完全隐藏。tabset 宽 0，宿主只占位；目录经左缘 hover 以圆角浮层盖在内容上。
  if (state === 'hidden') {
    return (
      <>
        <div ref={attachHost} className="nx-side-hidden-host" aria-hidden="true" />
        {floatOpen && createPortal(
          <div ref={floatElRef} className="nx-side-float">
            <div className="nx-side-host">{sidebarEl({ onExpand: expand })}</div>
          </div>,
          document.body,
        )}
      </>
    );
  }

  if (state === 'collapsed') {
    return (
      <div ref={attachHost} className="nx-rail-host">
        <button className="nx-rail" title="展开目录" aria-label="展开目录" onClick={expand}>
          <span className="nx-rail-btn" aria-hidden>»</span>
          <span className="nx-rail-label">目录</span>
        </button>
        {/* 轨底图标列：隐藏目录 + 插件入口 + 仓库管理 + 设置，纯图标（名称走 title），与展开态 sfoot 同源 */}
        <div className="nx-rail-acts">
          <button
            className="nx-rail-act" title="隐藏目录（鼠标移到屏幕左缘可再唤出）" aria-label="隐藏目录"
            onClick={hide}
          >
            <Icon name="back" size={15} />
          </button>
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
      {sidebarEl({ onHide: hide })}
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
