// 谱系图树布局：按 SPEC 的方向分层排布（当前竖向：根在最上、子节点逐层向下）。
// 同级节点沿 sibling 轴依次排开，父节点在该轴上居中于自己的子节点。
import type { ChainTreeNode } from '../../dir/task-utils.js';
import { NODE_H, NODE_W, SPEC } from './layout-orientation.js';

export interface LayoutNode {
  id: string;
  children: LayoutNode[];
  collapsed: boolean;
}

export interface NodePos {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
  /** 折叠时圆钮显示的后代数（整棵子树后裔总数） */
  descendantCount: number;
}

export interface LayoutResult {
  nodes: Map<string, NodePos>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/** ChainTreeNode → 布局输入；折叠集合按节点 id 记录。 */
export function toLayoutNode(
  tree: ChainTreeNode,
  collapsed: ReadonlySet<string>,
): LayoutNode {
  const id = String(tree.id);
  return {
    id,
    collapsed: collapsed.has(id),
    children: (tree.children || []).map((c) => toLayoutNode(c, collapsed)),
  };
}

/**
 * 分层布局：深度方向按层号排开，同级方向按叶子槽位依次排开，
 * 父节点在同级方向上居中于自己的子节点。
 *
 * 槽位只分给叶子（无子节点）与被折叠的节点——它们的子树不参与坐标分配，
 * 但后代数仍按完整树统计。
 */
export function layoutTree(roots: LayoutNode[]): LayoutResult {
  const positions = new Map<string, NodePos>();
  const { depthAxis, siblingAxis, levelGap, siblingGap, forestGap, padDepth, padSibling } = SPEC;
  const depthSize = depthAxis === 'x' ? NODE_W : NODE_H;
  const siblingSize = siblingAxis === 'x' ? NODE_W : NODE_H;

  const desc = new Map<string, number>();
  const countDesc = (n: LayoutNode): number => {
    let d = 0;
    for (const c of n.children) d += 1 + countDesc(c);
    desc.set(n.id, d);
    return d;
  };
  for (const r of roots) countDesc(r);

  // 同级方向的槽位游标：叶子依次占位，父节点居中于自己的子节点
  let cursor = padSibling;
  const siblingPosOf = (p: NodePos): number => (siblingAxis === 'x' ? p.x : p.y);

  const assign = (n: LayoutNode, depth: number): NodePos => {
    const hasChildren = n.children.length > 0;
    const isCollapsed = n.collapsed && hasChildren;
    const depthPos = padDepth + depth * (depthSize + levelGap);
    let siblingPos: number;
    if (!hasChildren || isCollapsed) {
      siblingPos = cursor;
      cursor += siblingSize + siblingGap;
    } else {
      const kids = n.children.map((c) => assign(c, depth + 1));
      const vals = kids.map(siblingPosOf);
      siblingPos = (Math.min(...vals) + Math.max(...vals)) / 2;
    }
    const pos: NodePos = {
      id: n.id,
      x: depthAxis === 'x' ? depthPos : siblingPos,
      y: depthAxis === 'x' ? siblingPos : depthPos,
      w: NODE_W,
      h: NODE_H,
      depth,
      hasChildren,
      collapsed: isCollapsed,
      descendantCount: desc.get(n.id) ?? 0,
    };
    positions.set(n.id, pos);
    return pos;
  };

  roots.forEach((root, i) => {
    assign(root, 0);
    if (i < roots.length - 1) cursor += forestGap;
  });

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of positions.values()) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x + p.w > maxX) maxX = p.x + p.w;
    if (p.y + p.h > maxY) maxY = p.y + p.h;
  }
  return { nodes: positions, bounds: { minX, minY, maxX, maxY } };
}
