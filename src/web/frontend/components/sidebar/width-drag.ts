// 侧栏宽度拖拽手感（纯函数）——指针位移 → 目标模式 + 目标宽度。
//
// 为什么单独成文件：这段判定踩过一个大坑（窄窗口下拖拽即闪屏），
// 判定必须是纯函数才能被单测钉死（事件与提示态留在 panel.tsx）。
//
// ── 坑 1：绝对阈值 vs 实际渲染宽 ──
// 阈值原本是**绝对像素**（下限 200 / 吸附带下缘 166 / 隐藏线 24），
// 但侧栏展开态的实际渲染宽由 FlexLayout 按 weight 比例分，**窄窗口下只有 150px
// 上下**（838px 视口实测 159px）——本来就低于 200。于是「右移 4px」算出的目标宽
// 159+4=163 < 166，被判成「越线收起」→ 侧栏塌成 icon 轨（**整棵目录树卸载**：
// 展开态与 icon 轨是两棵不同的 React 子树）→ 下一帧目标宽越过 166 又弹回展开
// （整棵树重挂载）= 肉眼看到的闪屏。
//
// 现在三处兜底：
//   1) 下限按**起拖时的实际宽度**缩放（floor = min(实际宽, 200)）：窄窗口下下限
//      就是它自己的实际宽——右移永远只增不减，不会误触收起；宽窗口下 floor 仍是
//      200，手感与从前一致；
//   2) 模式切换带**迟滞**：展开→收起看 floor-34，收起→展开要回到 floor。
//      指针在边界上来回不会反复切模式（切一次 = 目录树卸载重挂 = 闪）；
//   3) px ↔ weight 用**精确反解**（weightForWidth）而不是线性比例——见下。
//
// ── 坑 2：px ↔ weight 不是线性 ──
// FlexLayout 按 flex-grow 比例分行内空间：侧栏宽 = A*w/(w+S)（A=行内可用宽，
// S=兄弟 tabset 权重和）。旧的换算用**线性比例**（next = w*目标px/当前px），
// 只在「目标与当前很接近」时近似成立；从 icon 轨（29.6px）回到展开态时误差极大
// → 宽度要爬好几帧（实测 29.6 → 166 → 196 → 207 → …，每帧一次全工作区重渲染
// = 视觉上的「弹一下」）。精确反解一次命中，不爬。
//
// 坐标空间：整场拖拽的位移都从起拖点算（basePx + delta），模式切换**不重锚**
// ——重锚会让指针与边缘的对应关系漂移，手感跟着飘。

/** 展开态的名义下限（px）：侧栏宽到此为止就是「贴边」，再窄切 icon 轨。 */
export const MIN_PX = 200;
/** 阻尼行程（px）：下限之下这一段是吸附带，越过才切 icon 轨；也是模式切换的死区宽。 */
export const DETENT_BAND_PX = 34;
/** 从 icon 轨起拖时的展开阈值（px）：轨道自身宽 ~30，拖过 120 才展开。 */
export const REOPEN_PX = 120;
/** 再往左拖过这条线 → 完全隐藏（px）。 */
export const HIDE_PX = 24;

/** 拖拽过程中的侧栏模式。 */
export type WidthMode = 'expanded' | 'collapsed' | 'hidden';

/**
 * 拖拽阶段：
 *   free    = 跟手改宽度
 *   detent  = 吸附带里（锁死下限）
 *   collapse= 越线切 icon 轨（红线提示）
 *   hold    = 停在 icon 轨（从 icon 轨起拖时用）
 *   reopen  = 从 icon 轨拖回展开
 *   hide    = 完全隐藏
 */
export type WidthPhase = 'free' | 'detent' | 'collapse' | 'hold' | 'reopen' | 'hide';

/** 一次拖拽会话的状态。 */
export interface WidthDragState {
  mode: WidthMode;
  /**
   * 坐标空间：起拖点是展开态还是 icon 轨。
   * expanded = 位移从展开态的实际宽起算（下限按实际宽缩放）；
   * rail = 从轨道宽起算（阈值用名义值）。
   */
  origin: 'expanded' | 'rail';
  /** 起拖时侧栏的实际渲染宽（px）——目标宽从它线性映射。 */
  basePx: number;
  /** 展开态下限（px）：宽窗口 200；窄窗口=起拖实际宽。 */
  floor: number;
  /** 越过它切 icon 轨（= 下限 - 阻尼行程）。 */
  collapseAt: number;
}

/** 一次判定的结果。 */
export interface WidthDragStep {
  state: WidthDragState;
  /** 目标宽度（px）；null = 不改宽度（只切模式）。 */
  width: number | null;
  phase: WidthPhase;
}

/**
 * 开一次拖拽会话。
 *
 * @param origin 起拖点所在的空间（hidden 态由调用方先落到 collapsed 再进来）
 * @param basePx 起拖时侧栏的实际渲染宽
 */
export function startWidthDrag(origin: 'expanded' | 'rail', basePx: number): WidthDragState {
  if (origin === 'expanded') {
    // 窄窗口下实际宽本就不足 200：下限取它自己，右移只会变宽。
    const floor = Math.min(basePx, MIN_PX);
    return { mode: 'expanded', origin, basePx, floor, collapseAt: floor - DETENT_BAND_PX };
  }
  // 从 icon 轨起拖：轨道自身宽 ~30，拖过 120 才展开（旧手感）。
  return { mode: 'collapsed', origin, basePx, floor: MIN_PX, collapseAt: HIDE_PX };
}

/**
 * 一次 pointermove 的判定。
 *
 * target 是「指针从起拖点直线映射出来的宽度」——全程以起拖点为基准。
 */
export function stepWidthDrag(
  state: WidthDragState,
  startX: number,
  clientX: number,
): WidthDragStep {
  const target = state.basePx + (clientX - startX);

  if (state.origin === 'rail') {
    // icon 轨起手：右拖过 120 才展开；左拖过 24 完全隐藏。
    if (target >= REOPEN_PX) {
      return {
        state: { ...state, mode: 'expanded' },
        width: Math.max(state.floor, target),
        phase: 'reopen',
      };
    }
    if (target >= HIDE_PX) {
      return { state, width: null, phase: 'hold' };
    }
    return { state: { ...state, mode: 'hidden' }, width: null, phase: 'hide' };
  }

  // ── 展开态起手 ──
  if (state.mode === 'expanded') {
    if (target >= state.floor) {
      return { state, width: target, phase: 'free' };
    }
    if (target >= state.collapseAt) {
      return { state, width: state.floor, phase: 'detent' }; // 吸附带：锁死下限
    }
    if (target >= HIDE_PX) {
      return { state: { ...state, mode: 'collapsed' }, width: null, phase: 'collapse' };
    }
    return { state: { ...state, mode: 'hidden' }, width: null, phase: 'hide' };
  }

  // 已切出去（icon 轨 / 隐藏）：必须拖回下限才回来——死区防抖。
  if (target >= state.floor) {
    return { state: { ...state, mode: 'expanded' }, width: target, phase: 'free' };
  }
  if (target >= HIDE_PX) {
    return { state: { ...state, mode: 'collapsed' }, width: null, phase: 'collapse' };
  }
  return { state: { ...state, mode: 'hidden' }, width: null, phase: 'hide' };
}

/**
 * 反解 px ↔ weight 需要的两个量。
 *
 * FlexLayout 把每个 tabset 的内容 portal 到别处，tabset 自身是空的
 * （flex-basis 0），所以行内空间**纯按 flex-grow 比例分**：
 *   侧栏宽 = A * w / (w + S)
 *     A = 行内可用宽（容器宽 - 分隔线总宽），S = 兄弟 tabset 权重和。
 * 由此可反解：w = 目标px * S / (A - 目标px)。
 */
export interface WidthGeometry {
  /** 行内可用宽 A（px）。 */
  availPx: number;
  /** 兄弟 tabset 权重和 S。 */
  siblingWeight: number;
}

/**
 * 由当前（实测宽, 当前 weight, 兄弟权重和）反推行内可用宽 A。
 *
 * 必须在**同一时刻的一致状态**下取值：模型侧栏已切轨、DOM 还没重渲染时
 * 读到的宽与 weight 不是一对，算出的 A 会偏。
 */
export function rowAvailablePx(
  curPx: number,
  curWeight: number,
  siblingWeight: number,
): number {
  if (!(curPx > 0) || !(curWeight > 0)) return 0;
  return (curPx * (curWeight + siblingWeight)) / curWeight;
}

/**
 * 目标像素宽 → weight 的**精确解**（一次命中，不靠多帧自校正）。
 *
 * @param targetPx 目标像素宽
 * @param geom 行内几何（A 与 S），取自起拖时的一致状态
 * @returns 目标 weight；无法反解时返回 null（调用方保持现状）
 */
export function weightForWidth(targetPx: number, geom: WidthGeometry): number | null {
  const { availPx, siblingWeight } = geom;
  if (!(targetPx > 0) || !(availPx > 0) || !(siblingWeight > 0)) return null;
  const denom = availPx - targetPx;
  if (!(denom > 0)) return null; // 目标超过整行宽度：无从分配
  const next = (targetPx * siblingWeight) / denom;
  return Number.isFinite(next) && next > 0 ? next : null;
}

/**
 * weight → 渲染宽（px）的正向换算（weightForWidth 的逆）。
 *
 * 收敛判定必须用**模型空间的预测宽**跟目标比，不能读 DOM 实测宽：
 * 写完 weight 后 DOM 要到下一帧才跟上，读 DOM 会拿「上一帧的宽」当「当前宽」，
 * 于是每帧都判成还差一截 → 逐帧加码 → 宽度越走越快（实测 29.6→166→196→207…）。
 */
export function renderedPx(weight: number, geom: WidthGeometry): number {
  const { availPx, siblingWeight } = geom;
  if (!(weight > 0) || !(availPx > 0)) return 0;
  return (availPx * weight) / (weight + siblingWeight);
}
