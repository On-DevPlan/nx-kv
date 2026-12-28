// 谱系图树布局：自左向右分层，叶子纵向排，父节点垂直居中于子（移植 ob-ps tree-layout）。
import type { ChainTreeNode } from '../../dir/task-utils.js';

export const LAYOUT = {
  nodeW: 200,
  nodeH: 48,
  colGap: 54,
  rowGap: 12,
  forestGap: 44,
  padTop: 20,
  padLeft: 40,
} as const;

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

/** 从左到右分层布局；折叠节点的子树不参与坐标分配，但后代数仍按完整树统计。 */
export function layoutTree(roots: LayoutNode[]): LayoutResult {
  const positions = new Map<string, NodePos>();
  const { nodeW, nodeH, colGap, rowGap, forestGap, padLeft, padTop } = LAYOUT;

  const desc = new Map<string, number>();
  const countDesc = (n: LayoutNode): number => {
    let d = 0;
    for (const c of n.children) d += 1 + countDesc(c);
    desc.set(n.id, d);
    return d;
  };
  for (const r of roots) countDesc(r);

  let leaf = 0;
  const assign = (n: LayoutNode, depth: number): NodePos => {
    const hasChildren = n.children.length > 0;
    const isCollapsed = n.collapsed && hasChildren;
    const x = padLeft + depth * (nodeW + colGap);
    let y: number;
    if (!hasChildren || isCollapsed) {
      y = padTop + leaf * (nodeH + rowGap);
      leaf++;
    } else {
      const ys = n.children.map((c) => assign(c, depth + 1).y);
      y = (Math.min(...ys) + Math.max(...ys)) / 2;
    }
    const pos: NodePos = {
      id: n.id,
      x,
      y,
      w: nodeW,
      h: nodeH,
      depth,
      hasChildren,
      collapsed: isCollapsed,
      descendantCount: desc.get(n.id) ?? 0,
    };
    positions.set(n.id, pos);
    return pos;
  };

  for (const root of roots) {
    assign(root, 0);
    leaf += Math.round(forestGap / (nodeH + rowGap));
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of positions.values()) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x + p.w > maxX) maxX = p.x + p.w;
    if (p.y + p.h > maxY) maxY = p.y + p.h;
  }
  return { nodes: positions, bounds: { minX, minY, maxX, maxY } };
}
