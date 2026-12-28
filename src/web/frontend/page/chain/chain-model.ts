// 任务链两视图的纯口径（#401 建、#403 收敛）：主干识别、可见行构建、按 id 定位。
// 数据边界是 ChainTreeNode（/api/localtasks/chain 的 tree 字段），全部纯函数——
// 组件只管渲染，口径改动在这里测。
import type { ChainTreeNode } from '../dir/task-utils.js';
import { linkLabelOf } from '../../../../shared/links/kinds.js';

/** 缩进上限（分支深度封顶）：超过以「+N 深层」胶囊折叠，窄栏不被旁支嵌套吃穿。 */
export const MAX_DEPTH = 4;

/** 链根的边类型是后端补的视图伪类型（不是 task_links.type）。 */
const ORIGIN = 'origin';

/**
 * 主干集合：root + 沿 feedback 边的线性链。
 * 缩进上限只作用**分支深度**（旁支嵌套），主干反馈链恒在 depth 0–1 渲染——
 * 否则几十轮的主干会被「+N 深层」胶囊压住，树视图只看得见前几轮（#398 评审缺陷）。
 */
export function spineIdsOf(tree: ChainTreeNode): Set<string> {
  const ids = new Set<string>();
  const walk = (n: ChainTreeNode): void => {
    ids.add(String(n.id));
    for (const c of n.children || []) if (c.forkKind === 'feedback') walk(c);
  };
  walk(tree);
  return ids;
}

/** 按 id 找节点（DFS）；找不到返回 null。 */
export function nodeById(
  tree: ChainTreeNode | null | undefined,
  id: string | number,
): ChainTreeNode | null {
  if (!tree) return null;
  if (String(tree.id) === String(id)) return tree;
  for (const c of tree.children || []) {
    const hit = nodeById(c, id);
    if (hit) return hit;
  }
  return null;
}

/** 祖先路径（root → 父，不含自己）；找不到返回 []。 */
export function ancestorsOf(tree: ChainTreeNode, id: string | number): ChainTreeNode[] {
  const path: ChainTreeNode[] = [];
  const walk = (n: ChainTreeNode, acc: ChainTreeNode[]): boolean => {
    if (String(n.id) === String(id)) {
      path.push(...acc);
      return true;
    }
    for (const c of n.children || []) if (walk(c, [...acc, n])) return true;
    return false;
  };
  walk(tree, []);
  return path;
}

export interface ChainFilter {
  /** '' = 全部；'branch' = 只看旁支（非主干节点） */
  filter: string;
  q: string;
}

function matchOf(node: ChainTreeNode, spine: Set<string>, f: ChainFilter): boolean {
  if (f.filter === 'branch') return !spine.has(String(node.id));
  if (!f.q) return true;
  const s = f.q.toLowerCase();
  return String(node.id).includes(s) || String(node.excerpt || '').toLowerCase().includes(s);
}

/** 树视图的一行：节点 + 渲染缩进 + 是否被深层折叠胶囊挡住后代。 */
export interface ChainRow {
  node: ChainTreeNode;
  depth: number;
  /** 深层折叠生效时 = 被胶囊收起的直接子节点数（渲染「+N 深层」） */
  hiddenDeep: number;
}

/**
 * 树视图的可见行（一次 DFS，O(n)）：
 * - 旁支筛选 / 搜索下，主干与未命中节点只作下钻路径不渲染行，后代可达；
 * - 旁支分支深度超过 MAX_DEPTH 时整段子树折叠成一行胶囊（deepOpen 里登记的节点重新展开）；
 * - 用户手折的节点（collapsed）子树整段隐藏；
 * - 深层胶囊只在无搜索时生效（搜索要命中深层节点）。
 */
export function buildRows(
  tree: ChainTreeNode,
  spine: Set<string>,
  f: ChainFilter,
  collapsed: ReadonlySet<string | number>,
  deepOpen: ReadonlySet<string | number>,
): ChainRow[] {
  const rows: ChainRow[] = [];
  const hasMatch = (n: ChainTreeNode): boolean => {
    if (matchOf(n, spine, f)) return true;
    return (n.children || []).some(hasMatch);
  };
  // 节点的分支深度 = 祖先路径上非主干节点数；沿途累计，避免每行重算 O(n²)
  const walk = (n: ChainTreeNode, bd: number): void => {
    const kidsAll = n.children || [];
    const kids = kidsAll.filter(hasMatch);
    const hit = matchOf(n, spine, f);
    if (!hit && kidsAll.length) {
      // 路径下钻：自身不渲染，只走命中的后代
      for (const c of kids) walk(c, bd);
      return;
    }
    if (!hit) return;
    const isSpine = spine.has(String(n.id));
    const myBd = isSpine ? 0 : bd;
    const depth = Math.min(myBd, MAX_DEPTH);
    // 搜索要能命中深层节点 → 胶囊折叠只在无搜索时生效（与手折同一口径）
    const deepCut = !f.q && !isSpine && myBd > MAX_DEPTH && !deepOpen.has(String(n.id));
    const folded = collapsed.has(String(n.id)) && !f.q;
    rows.push({ node: n, depth, hiddenDeep: deepCut && kidsAll.length && !folded ? kidsAll.length : 0 });
    if (deepCut || folded) return;
    for (const c of kids) walk(c, isSpine ? 0 : myBd + 1);
  };
  walk(tree, 0);
  return rows;
}

/** 边类型的人读标签（链根伪类型 origin → 「起点」）。 */
export function kindLabelOf(forkKind: string | undefined, depth: number): string {
  const k = String(forkKind || '');
  if (!k || k === ORIGIN) return depth === 0 ? '起点' : '';
  return linkLabelOf(k) || k;
}

/** 谱系图的一张卡：主干卡横排，每张主干卡的非 feedback 子节点挂其上方。 */
export interface MapCard {
  node: ChainTreeNode;
  x: number;
  y: number;
  spine: boolean;
}

/** 谱系图布局常量（卡片 118×~44，列距 132，旁支行距 62）。 */
const MAP_COL_W = 132;
const MAP_SIDE_H = 62;
const MAP_SPINE_Y = 84;
const MAP_X0 = 12;

export interface MapLayout {
  cards: MapCard[];
  /** SVG 连线（主干间走 spine 粗线） */
  edges: Array<{ from: MapCard; to: MapCard; spine: boolean }>;
  /** 主干线性延续胶囊（+N 轮），null = 没截断 */
  tail: { x: number; y: number; fromRound: number; toRound: number; hidden: number } | null;
  width: number;
  height: number;
}

/**
 * 谱系图：主干压缩为前 12 张卡，其余轮次折叠成「+N 轮线性延续」胶囊——
 * 40+ 轮全画会横向溢出几百屏，分叉总览只需要看清「哪里分了叉」。
 */
export function layoutMap(tree: ChainTreeNode, spine: Set<string>, maxSpine = 12): MapLayout {
  const spineNodes: ChainTreeNode[] = [];
  const walk = (n: ChainTreeNode): void => {
    spineNodes.push(n);
    for (const c of n.children || []) if (c.forkKind === 'feedback') walk(c);
  };
  walk(tree);
  const shown = spineNodes.slice(0, maxSpine);
  const cards: MapCard[] = [];
  const cardOf = new Map<string, MapCard>();
  shown.forEach((n, i) => {
    const card: MapCard = { node: n, x: MAP_X0 + i * MAP_COL_W, y: MAP_SPINE_Y, spine: true };
    cards.push(card);
    cardOf.set(String(n.id), card);
    (n.children || [])
      .filter((c) => c.forkKind !== 'feedback')
      .forEach((c, j) => {
        const side: MapCard = { node: c, x: MAP_X0 + i * MAP_COL_W + 8, y: 12 + j * MAP_SIDE_H, spine: false };
        cards.push(side);
        cardOf.set(String(c.id), side);
      });
  });
  const edges = cards.flatMap((card) =>
    (card.node.children || [])
      .map((c) => cardOf.get(String(c.id)))
      .filter((t): t is MapCard => !!t)
      .map((t) => ({ from: card, to: t, spine: card.spine && t.spine })),
  );
  const hidden = spineNodes.length - shown.length;
  const tail = hidden > 0
    ? {
        x: MAP_X0 + shown.length * MAP_COL_W + 8,
        y: MAP_SPINE_Y,
        fromRound: Number(shown[shown.length - 1]?.round ?? 0) + 1,
        toRound: Number(spineNodes[spineNodes.length - 1]?.round ?? 0),
        hidden,
      }
    : null;
  const width = MAP_X0 + shown.length * MAP_COL_W + 150;
  const bottomCard = cards.reduce((m, c) => Math.max(m, c.y), 0);
  return { cards, edges, tail, width, height: Math.max(290, bottomCard + 90) };
}
