// #401 任务链两视图口径：主干识别、可见行、深层折叠、谱系图布局。
// 40 轮主干 + 旁支的压测形状对齐 .tool/ui/400 原型（方案 B 定稿）。
import { describe, expect, it } from 'vitest';
import {
  spineIdsOf, buildRows, ancestorsOf, nodeById, kindLabelOf, layoutMap, MAX_DEPTH,
} from './chain-model.js';
import type { ChainTreeNode } from '../dir/task-utils.js';

/** 造一条 rounds 轮主干（feedback 边），旁支挂第 at 轮主干下（deep = 旁支链长）。 */
function pressureTree(rounds: number, sides: Array<{ at: number; kind: string; deep?: number }>): ChainTreeNode {
  const mk = (id: number, kind: string, round: number, kids: ChainTreeNode[] = []): ChainTreeNode => ({
    id, forkKind: kind, round, excerpt: `节点 ${id}`, status: 'done', children: kids,
  });
  let next = 100;
  const root = mk(1, 'origin', 1);
  let spine = root;
  const sideRoots: Array<{ node: ChainTreeNode; deep: number; kind: string }> = [];
  for (let r = 2; r <= rounds; r++) {
    const node = mk(r, 'feedback', r);
    spine.children = [node];
    for (const s of sides) {
      if (s.at === r - 1) {
        const side = mk(next++, s.kind, r - 1);
        spine.children = [...(spine.children || []), side];
        sideRoots.push({ node: side, deep: s.deep || 0, kind: s.kind });
      }
    }
    spine = node;
  }
  // 旁支链：deep 个后代挂在旁支根下（分支深度 1..deep）
  for (const s of sideRoots) {
    let cur = s.node;
    for (let d = 0; d < s.deep; d++) {
      const kid = mk(next++, s.kind, 2);
      cur.children = [kid];
      cur = kid;
    }
  }
  // 当前轮 = 主干最后一轮
  const flat = allNodes(root);
  (flat[flat.length - 1] as ChainTreeNode).current = true;
  return root;
}

/** DFS 平铺整棵树（测试夹具用：找主干末轮 / 旁支全量）。 */
function allNodes(tree: ChainTreeNode): ChainTreeNode[] {
  const out: ChainTreeNode[] = [];
  const walk = (n: ChainTreeNode): void => {
    out.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(tree);
  return out;
}

describe('spineIdsOf', () => {
  it('主干 = root + feedback 链；旁支不在内', () => {
    const tree = pressureTree(3, [{ at: 2, kind: 'comment' }]);
    const spine = spineIdsOf(tree);
    expect(spine.has('1')).toBe(true);
    expect(spine.has('2')).toBe(true);
    expect(spine.has('3')).toBe(true);
    expect(spine.has('100')).toBe(false);
  });
});

describe('buildRows', () => {
  it('40 轮主干全可见（行数 = 轮数），主干深度恒 0', () => {
    const tree = pressureTree(40, []);
    const spine = spineIdsOf(tree);
    const rows = buildRows(tree, spine, { filter: '', q: '' }, new Set(), new Set());
    expect(rows.length).toBe(40);
    expect(rows.every((r) => r.depth === 0)).toBe(true);
  });

  it('深层旁支分支深度超上限时折叠成胶囊，展开后子树可见', () => {
    // 旁支根 bd=0，链 7 节点 → 末节 bd=6 > 4：该行渲染胶囊（收起 1 条子树）
    const tree = pressureTree(5, [{ at: 2, kind: 'comment', deep: 7 }]);
    const spine = spineIdsOf(tree);
    const rows = buildRows(tree, spine, { filter: '', q: '' }, new Set(), new Set());
    const folded = rows.filter((r) => r.hiddenDeep > 0);
    expect(folded.length).toBe(1);
    expect(folded[0]!.depth).toBeLessThanOrEqual(MAX_DEPTH);
    expect(folded[0]!.hiddenDeep).toBe(1);
    // 展开深层后胶囊消失，子树全部可见（打开整条旁支的所有节点）
    const openAll = new Set(allNodes(tree).filter((n) => !spine.has(String(n.id))).map((n) => String(n.id)));
    const rows2 = buildRows(tree, spine, { filter: '', q: '' }, new Set(), openAll);
    expect(rows2.length).toBeGreaterThan(rows.length);
    expect(rows2.find((r) => r.hiddenDeep > 0)).toBeUndefined();
  });

  it('搜索命中深层节点：祖先只作下钻路径，仅命中行渲染', () => {
    const tree = pressureTree(5, [{ at: 2, kind: 'comment', deep: 3 }]);
    const spine = spineIdsOf(tree);
    const rows = buildRows(tree, spine, { filter: '', q: '102' }, new Set(), new Set());
    expect(rows.length).toBe(1);
    expect(String(rows[0]!.node.id)).toBe('102');
  });

  it('旁支筛选：主干只作路径，行全是旁支', () => {
    const tree = pressureTree(5, [{ at: 2, kind: 'comment' }]);
    const spine = spineIdsOf(tree);
    const rows = buildRows(tree, spine, { filter: 'branch', q: '' }, new Set(), new Set());
    expect(rows.length).toBe(1);
    expect(rows[0]!.node.forkKind).toBe('comment');
  });

  it('手折节点隐藏整段子树', () => {
    const tree = pressureTree(6, [{ at: 3, kind: 'fork', deep: 1 }]);
    const spine = spineIdsOf(tree);
    // 折第 3 轮主干：其后 3 轮 + 挂在第 3 轮下的旁支全部隐藏
    const rows = buildRows(tree, spine, { filter: '', q: '' }, new Set(['3']), new Set());
    expect(rows.map((r) => String(r.node.id))).toEqual(['1', '2', '3']);
  });
});

describe('ancestorsOf / nodeById', () => {
  it('祖先路径 root → 父，不含自己；按 id 命中节点', () => {
    const tree = pressureTree(4, []);
    const path = ancestorsOf(tree, '4');
    expect(path.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(nodeById(tree, '4')?.id).toBe(4);
    expect(nodeById(tree, '999')).toBeNull();
  });
});

describe('layoutMap', () => {
  it('主干 40 轮截为 12 张卡 + 延续胶囊；旁支卡挂在对应主干列上方', () => {
    const tree = pressureTree(40, [{ at: 9, kind: 'comment' }]);
    const spine = spineIdsOf(tree);
    const map = layoutMap(tree, spine);
    const spineCards = map.cards.filter((c) => c.spine);
    expect(spineCards.length).toBe(12);
    expect(map.tail).not.toBeNull();
    expect(map.tail!.hidden).toBe(28);
    expect(map.tail!.toRound).toBe(40);
    const side = map.cards.find((c) => !c.spine);
    expect(side).toBeDefined();
    expect(side!.y).toBeLessThan(spineCards[0]!.y);
  });

  it('轮次少时无延续胶囊', () => {
    const tree = pressureTree(4, []);
    const map = layoutMap(tree, spineIdsOf(tree));
    expect(map.tail).toBeNull();
    expect(map.cards.length).toBe(4);
  });
});

describe('kindLabelOf', () => {
  it('origin/空 = 起点（根层）；comment/fork 走词表', () => {
    expect(kindLabelOf('origin', 0)).toBe('起点');
    expect(kindLabelOf(undefined, 0)).toBe('起点');
    expect(kindLabelOf('comment', 1)).toBe('评论');
    expect(kindLabelOf('fork', 1)).toBe('分支');
    expect(kindLabelOf('feedback', 1)).toBe('反馈');
  });
});
