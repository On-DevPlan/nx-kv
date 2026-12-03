// 侧栏两态（展开 / icon 按钮轨）——纯函数，供 panel.jsx 与单测共用。
//
// 状态落在 FlexLayout tabset 的 weight 上（布局存 localStorage，刷新后保持）：
//   collapsed W_COLLAPSED = 2.5  icon 按钮轨（约 41px @1440，仅一列图标按钮）
//   expanded  W_EXPANDED  = 16   展开态的**缺省**宽度（约 229px @1440）
//
// 展开宽度是自由的（≥ 200px 刚性下限由 panel 的拖拽手感保证），weight 只在
// 程序化切换时写缺省值；读盘时 ≥ 8 的存量宽度原样保留，不再吸附回 16。
//
// 判定阈值（读回存量布局时按 weight 分档）：< 8 → collapsed；≥ 8 → expanded。

export const W_COLLAPSED = 2.5;
export const W_EXPANDED = 16;

/** 侧栏两态：expanded 展开 / collapsed icon 按钮轨。 */
export type SideState = 'expanded' | 'collapsed';

/** 落模型的 tabset 属性（weight + 页签条开关）。 */
export interface SideStateAttrs {
  weight: number;
  enableTabStrip: boolean;
}

/** weight → 状态名；weight ≤ 0 / 非数（找不到 tabset / 异常）按展开处理 */
export function classifySideState(weight: unknown): SideState {
  const w = Number(weight);
  if (!Number.isFinite(w) || w <= 0) return 'expanded';
  return w < 8 ? 'collapsed' : 'expanded';
}

/**
 * 读盘后的 weight 归一：病态小值拉回可渲染档，避免「无侧栏也无把手」；
 * 展开档（≥8）的手拖宽度**原样保留**——200px 刚性下限由拖拽手感保证，归一不负责。
 *   ≤0 / 非数 → 展开缺省；< 8 → icon 轨（含旧布局的关闭档 / 被拖到近 0 的值）。
 */
export function normalizeSidebarWeight(weight: unknown): number {
  const w = Number(weight);
  if (!Number.isFinite(w) || w <= 0) return W_EXPANDED;
  return w < 8 ? W_COLLAPSED : w;
}

/** 状态 → 落模型的 tabset 属性（weight + 是否显示页签条）；未知状态按展开兜底 */
export function sideStateAttrs(state: string): SideStateAttrs {
  // enableTabStrip 恒 false：#33「面板无页签化」之后侧栏不该再有页签条——
  // 它还会**盖住工作区顶部面包屑**（侧栏面板从 y=0 起，页签条压在面包屑条上）。
  return {
    weight: state === 'collapsed' ? W_COLLAPSED : W_EXPANDED,
    enableTabStrip: false,
  };
}
