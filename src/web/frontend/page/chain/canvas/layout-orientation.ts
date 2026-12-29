// 谱系图的方向约定与几何：竖向排布（根在最上，子节点逐层向下展开）。
//
// 方向相关的常量与坐标计算只放在这一个文件——布局、连线、折叠圆钮、fit 边界
// 都从这里取。改排布方向只改 ORIENTATION 与 SPEC 两处，别处不再出现方向常量。

export type Orientation = 'horizontal' | 'vertical';

export const ORIENTATION: Orientation = 'vertical';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface OrientationSpec {
  /** 深度方向（父 → 子）走的轴 */
  depthAxis: 'x' | 'y';
  /** 同级兄弟排布走的轴 */
  siblingAxis: 'x' | 'y';
  /** 层与层之间的间距 */
  levelGap: number;
  /** 同级兄弟之间的间距 */
  siblingGap: number;
  /** 多个根之间的额外间距 */
  forestGap: number;
  /** 深度方向起点留白 */
  padDepth: number;
  /** 同级方向起点留白 */
  padSibling: number;
}

export const SPEC: OrientationSpec = ORIENTATION === 'vertical'
  ? {
    depthAxis: 'y',
    siblingAxis: 'x',
    levelGap: 60,
    siblingGap: 44,
    forestGap: 64,
    padDepth: 20,
    padSibling: 40,
  }
  : {
    depthAxis: 'x',
    siblingAxis: 'y',
    levelGap: 54,
    siblingGap: 12,
    forestGap: 44,
    padDepth: 40,
    padSibling: 20,
  };

/** 节点卡片尺寸（两个方向一致） */
export const NODE_W = 200;
export const NODE_H = 48;

/** 折叠圆钮：半径 + 挂在卡片外的距离 */
export const TOGGLE_R = 9;
export const TOGGLE_DX = 13;

/** 圆钮挂在卡片外侧，fit 边界要把这部分空间算进去 */
export const TOGGLE_PAD = TOGGLE_DX + TOGGLE_R;

/** 连线端点：父卡 → 子卡，沿深度方向相接 */
export function edgeAnchors(
  parent: Rect,
  child: Rect,
): { x1: number; y1: number; x2: number; y2: number } {
  return SPEC.depthAxis === 'x'
    ? {
      x1: parent.x + parent.w,
      y1: parent.y + parent.h / 2,
      x2: child.x,
      y2: child.y + child.h / 2,
    }
    : {
      x1: parent.x + parent.w / 2,
      y1: parent.y + parent.h,
      x2: child.x + child.w / 2,
      y2: child.y,
    };
}

/** 贝塞尔控制点：沿深度方向拉控制点，曲线朝子节点平滑散开 */
export function edgeControl(e: { x1: number; y1: number; x2: number; y2: number }): [number, number, number, number] {
  if (SPEC.depthAxis === 'x') {
    const mx = (e.x1 + e.x2) / 2;
    return [mx, e.y1, mx, e.y2];
  }
  const my = (e.y1 + e.y2) / 2;
  return [e.x1, my, e.x2, my];
}

/** 折叠圆钮中心：挂在父卡通往子节点的那一侧 */
export function toggleCenter(node: Rect): { x: number; y: number } {
  return SPEC.depthAxis === 'x'
    ? { x: node.x + node.w + TOGGLE_DX, y: node.y + node.h / 2 }
    : { x: node.x + node.w / 2, y: node.y + node.h + TOGGLE_DX };
}

/**
 * 折叠圆钮命中判定——**纯查询**：只回答「指针下是不是圆钮」，
 * 不改任何状态。悬停判光标与点击判定都调它，真正的折叠动作另走一步
 * （悬停就折叠是 #408 实测抓出来的老 bug：鼠标扫过圆钮顺手把节点折了）。
 */
export function toggleHitAt(
  nodes: Iterable<{ id: string; x: number; y: number; w: number; h: number; hasChildren: boolean }>,
  wx: number,
  wy: number,
  scale: number,
): string | null {
  const r = Math.max(TOGGLE_R + 3, 6 / scale);
  for (const n of nodes) {
    if (!n.hasChildren) continue;
    const c = toggleCenter(n);
    if (Math.hypot(wx - c.x, wy - c.y) <= r) return n.id;
  }
  return null;
}

/** fit 边界：把圆钮挂在卡片外的那一侧补进来 */
export function boundsWithToggle(b: Bounds): Bounds {
  return SPEC.depthAxis === 'x'
    ? { minX: b.minX, minY: b.minY, maxX: b.maxX + TOGGLE_PAD, maxY: b.maxY }
    : { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY + TOGGLE_PAD };
}
