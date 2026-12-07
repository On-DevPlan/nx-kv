// 双链纯函数单测（vitest 车道 · colocated）。口径与 tests/unit 互补：
// 这里钉 resolveWikiLink 的解析顺序与 normalizeWikiTarget 的归一口径。
import { describe, expect, it } from 'vitest';
import { normalizeWikiTarget, parseWikiLinks, resolveWikiLink } from './wikilink.js';

describe('parseWikiLinks', () => {
  it('解析 target 与 label（目标在前，| 后是显示文本），label 缺省同 target', () => {
    expect(parseWikiLinks('见 [[nx-kv]] 与 [[group/nx/手册|指南]]')).toEqual([
      { target: 'nx-kv', label: 'nx-kv' },
      { target: 'group/nx/手册', label: '指南' },
    ]);
  });

  it('空 target（[[]] / [[|x]]）跳过，无双链返回空数组', () => {
    expect(parseWikiLinks('[[|x]] [[]] 普通文本')).toEqual([]);
    expect(parseWikiLinks(null)).toEqual([]);
  });

  it('全局正则不泄漏 lastIndex：连续调用结果一致', () => {
    const once = parseWikiLinks('[[a]] [[b]]');
    expect(parseWikiLinks('[[a]] [[b]]')).toEqual(once);
  });
});

describe('normalizeWikiTarget', () => {
  it('剥 .md 尾、压空白、小写（Windows 不分大小写的统一口径）', () => {
    expect(normalizeWikiTarget('Docs/手册.MD')).toBe('docs/手册');
    expect(normalizeWikiTarget('A   B')).toBe('a b');
    expect(normalizeWikiTarget(null)).toBe('');
  });
});

describe('resolveWikiLink', () => {
  const index = [
    { docId: 'd1', name: 'readme', path: 'D:\\Docs\\readme.md' },
    { docId: 'd2', name: '手册' },
    { docId: 'd3', name: 'readme' },
  ];

  it('空索引 / 空目标 → null（未解析，不猜）', () => {
    expect(resolveWikiLink('readme', [])).toBeNull();
    expect(resolveWikiLink('readme', 'not-an-array')).toBeNull();
    expect(resolveWikiLink('  ', index)).toBeNull();
  });

  it('外部 path 精确命中优先于同名（先认地址再认名字）', () => {
    expect(resolveWikiLink('D:/Docs/readme.md', index)).toEqual({ docId: 'd1' });
  });

  it('文件名唯一命中；多命中返回候选列表；未命中返回 null', () => {
    expect(resolveWikiLink('手册.md', index)).toEqual({ docId: 'd2' });
    expect(resolveWikiLink('readme', index)).toEqual({ candidates: ['d1', 'd3'] });
    expect(resolveWikiLink('不存在', index)).toBeNull();
  });

  it('带路径的目标按末段文件名解析', () => {
    expect(resolveWikiLink('group/nx/手册', index)).toEqual({ docId: 'd2' });
  });
});
