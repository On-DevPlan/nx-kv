// 侧栏三态（展开 / icon 按钮轨 / 完全隐藏）——纯函数，供 panel.tsx 与单测共用。
//
// 状态落在 FlexLayout tabset 的 weight 上（布局存 localStorage，刷新后保持）：
//   hidden    W_HIDDEN    = 0.01  完全隐藏（tabset 宽 0；靠左缘热区 hover 浮出圆角面板）
//   collapsed W_COLLAPSED = 2.5   icon 按钮轨（宽度由 RAIL_PX 钉死，仅一列图标按钮）
//   expanded  W_EXPANDED  = 16    展开态的**缺省**宽度（约 229px @1440）
//
// 展开宽度是自由的（≥ 200px 刚性下限由 panel 的拖拽手感保证），weight 只在
// 程序化切换时写缺省值；读盘时 ≥ 8 的存量宽度原样保留，不再吸附回 16。
//
// 判定阈值（读回存量布局时按 weight 分档）：< 0.5 → hidden；< 8 → collapsed；≥ 8 → expanded。

export const W_HIDDEN = 0.01;
export const W_COLLAPSED = 2.5;
export const W_EXPANDED = 16;
/**
 * icon 轨的**固定像素宽**（与 shell.css 的 `--rail-w` 同值）。
 * 只靠 weight 时渲染宽 = 行宽 × w/(w+兄弟权重和)：兄弟 tabset 权重一小（被拖窄 /
 * 侧栏落进子行）轨道就会被撑到上百 px（#253）。min/max 同值钉死，轨道不再随布局漂。
 */
export const RAIL_PX = 52;
/** hidden 与 collapsed 的分界：写盘值 W_HIDDEN 远低于它，存量「关闭档」小值也归隐藏。 */
const W_HIDE_MAX = 0.5;

/** 侧栏三态：expanded 展开 / collapsed icon 按钮轨 / hidden 完全隐藏（hover 左缘浮出）。 */
export type SideState = 'expanded' | 'collapsed' | 'hidden';

/** 落模型的 tabset 属性（weight + 页签条开关 + 宽度钳制）。 */
export interface SideStateAttrs {
  weight: number;
  enableTabStrip: boolean;
  /** hidden 要 0 才真的没有宽度；展开态写回 1（库默认）；icon 轨钉死 RAIL_PX。 */
  minWidth: number;
  /** icon 轨钉死 RAIL_PX；其余态 undefined = 删掉属性（回库默认 99999，不留轨道的钳制）。 */
  maxWidth: number | undefined;
}

/** weight → 状态名；weight ≤ 0 / 非数（找不到 tabset / 异常）按展开处理 */
export function classifySideState(weight: unknown): SideState {
  const w = Number(weight);
  if (!Number.isFinite(w) || w <= 0) return 'expanded';
  if (w < W_HIDE_MAX) return 'hidden';
  return w < 8 ? 'collapsed' : 'expanded';
}

/**
 * 读盘后的 weight 归一：病态小值拉回可渲染档，避免「无侧栏也无把手」；
 * 展开档（≥8）的手拖宽度**原样保留**——200px 刚性下限由拖拽手感保证，归一不负责。
 *   ≤0 / 非数 → 展开缺省；< 0.5 → 隐藏档；< 8 → icon 轨。
 */
export function normalizeSidebarWeight(weight: unknown): number {
  const w = Number(weight);
  if (!Number.isFinite(w) || w <= 0) return W_EXPANDED;
  if (w < W_HIDE_MAX) return W_HIDDEN;
  return w < 8 ? W_COLLAPSED : w;
}

/** 状态 → 落模型的 tabset 属性（weight + 是否显示页签条 + 最小宽）；未知状态按展开兜底 */
export function sideStateAttrs(state: string): SideStateAttrs {
  // enableTabStrip 恒 false：#33「面板无页签化」之后侧栏不该再有页签条——
  // 它还会**盖住工作区顶部面包屑**（侧栏面板从 y=0 起，页签条压在面包屑条上）。
  return {
    weight: state === 'hidden' ? W_HIDDEN : state === 'collapsed' ? W_COLLAPSED : W_EXPANDED,
    enableTabStrip: false,
    minWidth: state === 'hidden' ? 0 : state === 'collapsed' ? RAIL_PX : 1,
    maxWidth: state === 'collapsed' ? RAIL_PX : undefined,
  };
}
