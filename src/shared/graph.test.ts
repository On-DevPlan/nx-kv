// 有向图可达性单测（vitest 车道 · colocated）。环检测的唯一实现在此，
// 这里钉：方向语义、平凡情形、环不死循环。
import { describe, expect, it } from 'vitest';
import { reaches, wouldCycleAfterLink } from './graph.js';

/** 邻接表 → NextFn 的小夹具（NextFn 参数是 string | number，键统一走 String）。 */
const graph = (adj: Record<string, string[]>) => (n: string | number) => adj[String(n)] ?? [];

describe('reaches', () => {
  it('start===target 平凡可达；直接边与深链可达', () => {
    expect(reaches(graph({}), 'a', 'a')).toBe(true);
    expect(reaches(graph({ a: ['b'] }), 'a', 'b')).toBe(true);
    expect(reaches(graph({ a: ['b'], b: ['c'], c: ['d'] }), 'a', 'd')).toBe(true);
  });

  it('不可达返回假；环不死循环（seen 去重）', () => {
    expect(reaches(graph({ a: ['b'], b: ['a'] }), 'a', 'c')).toBe(false);
    expect(reaches(graph({ a: ['b'], b: ['c'], c: ['a'] }), 'c', 'b')).toBe(true);
  });

  it('方向由 next 决定：反向查询不可达', () => {
    expect(reaches(graph({ a: ['b'] }), 'b', 'a')).toBe(false);
  });
});

describe('wouldCycleAfterLink', () => {
  it('加 u→v 成环 ⟺ v ⇝ u', () => {
    const adj: Record<string, string[]> = { a: ['b'], b: ['c'] };
    const next = graph(adj);
    expect(wouldCycleAfterLink(next, 'c', 'a')).toBe(true); // a⇝c 已存在，c→a 成环
    expect(wouldCycleAfterLink(next, 'a', 'c')).toBe(false); // c⇝a 不存在
    expect(wouldCycleAfterLink(next, 'x', 'a')).toBe(false); // 新节点自由入边
  });
});
