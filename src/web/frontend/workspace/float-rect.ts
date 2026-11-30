// 浮窗「权威矩形」登记处（纯数据，无 DOM 依赖）。
//
// 为什么需要：flexlayout 的 LayoutInternal.updateRect 会用 getBoundingClientRect 去量浮窗、
// 把量到的矩形写回 layout.rect。**只要浮窗元素身上挂着会改尺寸的 transform**（历史的
// 入场弹性动画就是 transform: scale(0.6→1)，见 styles-v2/shell.css 的说明），
// ResizeObserver 的首回调就会落在动画期间，量到缩小版并写回模型 + 落盘：
//   · 打开路径：内部页签按 0.6 倍排版 → 打开瞬间内容只有窗口六成，要等动画结束回流才撑满；
//   · 恢复路径：落盘的 rect 已是缩小版，每刷一次再乘一次 0.6（实测 1295×840 → 888×576 → 532×346）。
//
// 现在的正解是**动画不做尺寸变换**（淡入），量测在第一帧就是真实矩形。本模块留作兜底：
// 万一矩形仍被量歪（将来又加回 transform 动画、或别的层级加了 scale），打开/读盘两个入口
// 会把**目标矩形**登记为权威值，动画落定后由 open.ts 的 reflowFloatLayouts 按这份值写回。
//
// 注意：读盘时登记的是**存盘值本身**，所以「历史上已被写小的存档」不会被自动放大——那个
// 尺寸此刻是自洽的（内容照样满幅，探针实测 gap 0/0），要不要放大属于用户偏好，不擅自动。

/** 浮窗矩形的结构形状（与 flexlayout 的 Rect 同构，这里不引库） */
export interface FloatRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 模型里取 layouts 的运行时形状：flexlayout 0.11 的 .d.ts 没声明 `getLayouts`
 * （运行时存在，workspace/open.ts 同样打补丁）。
 */
interface ModelWithLayouts {
  getLayouts(): Map<string, { isMainLayout(): boolean; getType(): string; getRect(): FloatRect }>;
}

/** layoutId → 权威矩形 */
const REGISTRY = new Map<string, FloatRect>();

/** 登记一个浮窗的目标矩形（打开时算出来的那个）。 */
export function rememberFloatRect(layoutId: string, rect: FloatRect): void {
  REGISTRY.set(layoutId, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
}

/**
 * 读盘后登记所有浮窗的当前矩形。
 *
 * 必须在**渲染之前**调用（loadModel 里、Model.fromJson 之后）：此刻 rect 还是存盘里的值，
 * 动画与 ResizeObserver 都还没跑，没被污染。
 */
export function rememberFloatRects(model: object): void {
  const rt = model as ModelWithLayouts;
  if (typeof rt.getLayouts !== 'function') return;
  for (const [id, layout] of rt.getLayouts()) {
    if (layout.isMainLayout() || layout.getType() !== 'float') continue;
    rememberFloatRect(id, layout.getRect());
  }
}

/** 取权威矩形的副本（没有 → null）。 */
export function floatRectOf(layoutId: string): FloatRect | null {
  const r = REGISTRY.get(layoutId);
  return r ? { ...r } : null;
}

/** 忘掉一个浮窗（关闭浮窗 / 用户开始拖拽时）。 */
export function forgetFloatRect(layoutId: string): void {
  REGISTRY.delete(layoutId);
}

/** 剪掉已经不存在的浮窗（回流后调用，避免登记表随会话无限增长）。 */
export function pruneFloatRects(aliveIds: readonly string[]): void {
  const alive = new Set(aliveIds);
  for (const id of [...REGISTRY.keys()]) if (!alive.has(id)) REGISTRY.delete(id);
}

/**
 * 判定「当前矩形是不是权威矩形被入场动画等比缩小后的样子」。
 *
 * 入场动画从 scale(0.6) 起步，所以污染值的倍率落在 0.6~1 之间；取 0.5~0.95 留一点余量
 * （动画中的过冲/取整），同时也把「用户自己缩到一半以下」排除在外，避免把人拖的尺寸拽回去。
 */
export function isScaledCopy(authoritative: FloatRect, current: FloatRect): boolean {
  const { width: aw, height: ah } = authoritative;
  const { width: cw, height: ch } = current;
  if (!(aw > 0 && ah > 0 && cw > 0 && ch > 0)) return false;
  const rx = cw / aw;
  const ry = ch / ah;
  return Math.abs(rx - ry) <= 0.05 && rx >= 0.5 && rx <= 0.95;
}

/** 清空登记表（单测与「重置布局」用）。 */
export function resetFloatRects(): void {
  REGISTRY.clear();
}
