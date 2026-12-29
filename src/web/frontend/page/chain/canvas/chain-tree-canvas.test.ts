// 谱系图 canvas 树图单测：布局 / 视口 / 折叠 / 渲染快照。
import { describe, expect, it } from 'vitest';
import { layoutTree, toLayoutNode } from './tree-layout.js';
import { edgeAnchors, NODE_H, NODE_W, SPEC, toggleCenter, toggleHitAt } from './layout-orientation.js';
import {
  defaultViewport, screenToWorld, zoomAt, pan, fitViewport, centerViewport, VIEWPORT_CLAMP,
} from './viewport.js';
import { ChainTreeCanvas } from './chain-tree-canvas.js';
import { readTheme, hexToRgba } from './canvas-renderer.js';
import { spineIdsOf } from '../chain-model.js';
import type { ChainTreeNode } from '../../dir/task-utils.js';

function node(id: number, children: ChainTreeNode[] = [], extra: Partial<ChainTreeNode> = {}): ChainTreeNode {
  return { id, forkKind: 'feedback', round: id, excerpt: `摘要 ${id}`, status: 'done', children, ...extra };
}

/** 40 轮主干 + 第 4 轮下挂 2 条旁支（其中一条带 2 层后代），共 44 节点。 */
function chainTree(): ChainTreeNode {
  const side = node(102, [node(103, [node(104, [], { forkKind: 'comment' })], { forkKind: 'comment' })], { forkKind: 'comment' });
  const side2 = node(105, [], { forkKind: 'fork' });
  const root = node(1, []);
  let cur = root;
  for (let r = 2; r <= 40; r++) {
    const kids: ChainTreeNode[] = [node(r, [], { forkKind: 'feedback' })];
    if (r === 4) kids.push(side, side2);
    cur.children = kids;
    cur = kids[0]!;
  }
  return root;
}

function allIds(tree: ChainTreeNode): string[] {
  const out: string[] = [];
  const walk = (n: ChainTreeNode): void => {
    out.push(String(n.id));
    for (const c of n.children || []) walk(c);
  };
  walk(tree);
  return out;
}

describe('tree-layout', () => {
  it('竖向分层：根在最上、子节点逐层向下，同层 y 相同，父节点水平居中于子', () => {
    const tree = node(1, [node(2), node(3, [node(4), node(5)])], { forkKind: 'origin' });
    const res = layoutTree([toLayoutNode(tree, new Set())]);
    expect(res.nodes.size).toBe(5);
    const p1 = res.nodes.get('1')!;
    const p2 = res.nodes.get('2')!;
    const p3 = res.nodes.get('3')!;
    expect(p1.y).toBe(SPEC.padDepth);
    expect(p2.y).toBe(p1.y + NODE_H + SPEC.levelGap);
    expect(p3.y).toBe(p2.y);
    expect(p1.x).toBe((p2.x + p3.x) / 2);
    const p4 = res.nodes.get('4')!, p5 = res.nodes.get('5')!;
    expect(p5.x - p4.x).toBeGreaterThanOrEqual(NODE_W + SPEC.siblingGap);
    expect(p3.x).toBe((p4.x + p5.x) / 2);
  });

  it('连线沿深度方向：父卡底边 → 子卡顶边；折叠圆钮挂在父卡下沿', () => {
    const tree = node(1, [node(2)], { forkKind: 'origin' });
    const res = layoutTree([toLayoutNode(tree, new Set())]);
    const p1 = res.nodes.get('1')!;
    const p2 = res.nodes.get('2')!;
    const a = edgeAnchors(p1, p2);
    expect(a.x1).toBe(p1.x + p1.w / 2);
    expect(a.y1).toBe(p1.y + p1.h);
    expect(a.x2).toBe(p2.x + p2.w / 2);
    expect(a.y2).toBe(p2.y);
    expect(a.y1).toBeLessThan(a.y2);
    const t = toggleCenter(p1);
    expect(t.x).toBe(p1.x + p1.w / 2);
    expect(t.y).toBeGreaterThan(p1.y + p1.h);
  });

  it('折叠圆钮命中是纯查询：重复问结果不变，不带任何副作用', () => {
    const tree = node(1, [node(2)], { forkKind: 'origin' });
    const res = layoutTree([toLayoutNode(tree, new Set())]);
    const p1 = res.nodes.get('1')!;
    const c = toggleCenter(p1);
    expect(toggleHitAt(res.nodes.values(), c.x, c.y, 1)).toBe('1');
    // 卡片正中不是圆钮
    expect(toggleHitAt(res.nodes.values(), p1.x + p1.w / 2, p1.y + p1.h / 2, 1)).toBeNull();
    // 纯函数：再问一次还是同一个（悬停判光标不该顺手折叠）
    expect(toggleHitAt(res.nodes.values(), c.x, c.y, 1)).toBe('1');
  });

  it('折叠节点：子树隐藏，后代数按完整树统计', () => {
    const tree = chainTree();
    const collapsed = new Set(['4']);
    const res = layoutTree([toLayoutNode(tree, collapsed)]);
    expect(res.nodes.size).toBe(allIds(tree).length - 36);
    expect(res.nodes.get('4')!.collapsed).toBe(true);
    expect(res.nodes.get('4')!.descendantCount).toBe(36);
    expect(res.nodes.has('5')).toBe(false);
    expect(res.nodes.has('40')).toBe(false);
  });
});

describe('viewport', () => {
  it('screenToWorld 与 zoomAt 互逆，光标锚点保持不动', () => {
    const vp = { tx: 37, ty: -12, scale: 0.8 };
    const w = screenToWorld(210, 140, vp);
    const next = zoomAt(vp, 210, 140, 1.5);
    const w2 = screenToWorld(210, 140, next);
    expect(w2.x).toBeCloseTo(w.x);
    expect(w2.y).toBeCloseTo(w.y);
    expect(next.scale).toBeCloseTo(1.2);
  });

  it('缩放钳位在 [0.2, 3]，pan 只改平移量', () => {
    let vp = defaultViewport();
    for (let i = 0; i < 30; i++) vp = zoomAt(vp, 100, 100, 0.5);
    expect(vp.scale).toBe(VIEWPORT_CLAMP.minScale);
    for (let i = 0; i < 30; i++) vp = zoomAt(vp, 100, 100, 2);
    expect(vp.scale).toBe(VIEWPORT_CLAMP.maxScale);
    const p = pan(vp, 25, -8);
    expect(p.tx).toBe(vp.tx + 25);
    expect(p.ty).toBe(vp.ty - 8);
    expect(p.scale).toBe(vp.scale);
  });

  it('fitViewport / centerViewport 对 0 尺寸不产生 NaN', () => {
    const bounds = { minX: 40, minY: 20, maxX: 9000, maxY: 620 };
    const fit = fitViewport(bounds, 0, 0);
    expect(Number.isFinite(fit.tx)).toBe(true);
    expect(Number.isFinite(fit.scale)).toBe(true);
    const c = centerViewport(fit, 100, 50, 400, 300);
    expect(Number.isFinite(c.tx)).toBe(true);
    expect(Number.isFinite(c.ty)).toBe(true);
  });
});

describe('ChainTreeCanvas 快照', () => {
  it('40 轮主干 + 旁支全量绘制，不截断；折叠后节点数减少，圆钮显示后代数', () => {
    const tree = chainTree();
    expect(spineIdsOf(tree).size).toBe(40);
    const ctrl = new ChainTreeCanvas();
    ctrl.update(tree, '4', new Set(), undefined);
    const snap = ctrl.snapshot();
    expect(snap.nodes.length).toBe(allIds(tree).length);
    expect(snap.nodes.find((n) => n.id === '4')!.label).toContain('#4 · R4');
    expect(snap.nodes.find((n) => n.id === '4')!.hasChildren).toBe(true);
    expect(snap.nodes.find((n) => n.id === '4')!.collapsed).toBe(false);
    expect(snap.edges.length).toBe(allIds(tree).length - 1);
    // 竖向：连线一律自上而下（父卡底边 → 子卡顶边）
    expect(snap.edges.every((e) => e.y1 < e.y2)).toBe(true);
    expect(allIds(tree).length).toBeGreaterThan(40);

    ctrl.setCollapsed(new Set(['4']), tree, '4');
    const folded = ctrl.snapshot();
    expect(folded.nodes.length).toBe(allIds(tree).length - 36);
    expect(folded.positions.get('4')!.collapsed).toBe(true);
    expect(folded.positions.get('4')!.descendantCount).toBe(36);
    expect(folded.positions.has('5')).toBe(false);
    expect(folded.positions.has('40')).toBe(false);
    ctrl.destroy();
  });

  it('主题取色与 rgba 转换', () => {
    expect(readTheme().status.pending).toBe('#8a8f98');
    expect(hexToRgba('#2f6f5e', 0.2)).toBe('rgba(47,111,94,0.2)');
  });
});
