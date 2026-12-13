// 交付轮次上下文里的谱系树：以最初需求为根、含所有旁支后代的整棵树。
//
// 与 taskChain.tree 的区别：后者只沿「本轮 ← 祖先」单路径向上包，丢掉兄弟旁支；
// 交付要给 agent 看的是整棵树（这里有哪几条并行的活、本轮在哪个位置）。
// seen 防环（脏数据可造环）；一父约束保证不会重复挂同一节点。
import { tasks as tasksRepo } from '../infra/repo/index.js';
import { roundOfReopenCount } from '../../../core/db/task-round.js';
import { linkLabelOf } from '../../../shared/links/kinds.js';
import type { ChildLinkNode } from '../infra/repo/links.js';

/** 谱系树节点（chainBrief.root）：id 是任务号（seq），kind 是到达该节点的派生边类型。 */
export interface ChainTreeNode {
  id: number;
  round: number;
  title: string;
  kind: string;
  current: boolean;
  children: ChainTreeNode[];
}

export function lineageTreeOf(rootId: number, selfId: number, links: Map<number, ChildLinkNode[]>): ChainTreeNode | null {
  const seen = new Set<number>();
  const briefOf = (id: number): Pick<ChainTreeNode, 'id' | 'round' | 'title'> | null => {
    const w = tasksRepo.getTaskRowById(id);
    if (!w) return null;
    const firstLine = String(w.task.text ?? '')
      .split('\n')
      .map((l: string) => l.trim())
      .find(Boolean) || '';
    return {
      id: Number(w.task.id),
      round: roundOfReopenCount(w.task.reopenCount),
      title: firstLine.replace(/^#+\s*/, '').slice(0, 80),
    };
  };
  const walk = (id: number, kind: string): ChainTreeNode | null => {
    if (seen.has(id)) return null;
    seen.add(id);
    const brief = briefOf(id);
    if (!brief) return null;
    const kids = links.get(id) || [];
    return {
      ...brief,
      kind,
      current: id === selfId,
      children: kids
        .map((c) => walk(Number(c.srcId), String(c.type || '')))
        .filter((n): n is ChainTreeNode => !!n),
    };
  };
  return walk(rootId, '');
}

/** 谱系树的人读文本：缩进 + └─ 表达层级，边上带派生类型标签，本轮用 ● 标出。 */
export function renderLineageTree(root: ChainTreeNode | null): string {
  if (!root) return '';
  const lines: string[] = ['任务树（完整的任务关系，● 是当前这一轮）：'];
  const walk = (n: ChainTreeNode, indent: string, last: boolean, prefix: string): void => {
    const tag = n.kind ? `（${linkLabelOf(n.kind)}）` : '';
    const mark = n.current ? '●' : '○';
    lines.push(`${indent}${prefix}${mark} #${n.id}《${n.title}》第 ${n.round} 轮${tag}${n.current ? ' ← 这一轮' : ''}`);
    const next = indent + (prefix ? (last ? '  ' : '│ ') : '');
    n.children.forEach((c, i) => walk(c, next, i === n.children.length - 1, i === n.children.length - 1 ? '└─ ' : '├─ '));
  };
  walk(root, '', true, '');
  return lines.join('\n');
}
