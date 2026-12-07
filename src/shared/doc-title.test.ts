// 文档标题口径单测（vitest 车道 · colocated）。#168 的验收线：
// 标题 = 正文**第一行**的 `# 标题`，其余一律不算（首行是正文就不顶替标题）。
import { describe, expect, it } from 'vitest';
import { docTitleFromMd, hasDocTitleLine, setDocTitleInMd } from './doc-title.js';

describe('docTitleFromMd', () => {
  it('首行是 `# 标题` 取其文字', () => {
    expect(docTitleFromMd('# 标题\n正文')).toBe('标题');
    expect(docTitleFromMd('#  带空格  ')).toBe('带空格');
  });

  it('首行不是 # 标题返回空串（正文不顶替标题；后面的 # 行也不算）', () => {
    expect(docTitleFromMd('正文第一行\n# 后面的标题')).toBe('');
    expect(docTitleFromMd('## 二级不算')).toBe('');
    expect(docTitleFromMd('#无空格不算')).toBe('');
    expect(docTitleFromMd('')).toBe('');
  });

  it('frontmatter 跳过，BOM 容忍', () => {
    expect(docTitleFromMd('---\nkey: v\n---\n\n# 真标题\n正文')).toBe('真标题');
    expect(docTitleFromMd('﻿# BOM标题')).toBe('BOM标题');
  });
});

describe('hasDocTitleLine', () => {
  it('首行有 # 标题为真，否则假', () => {
    expect(hasDocTitleLine('# 有')).toBe(true);
    expect(hasDocTitleLine('没有')).toBe(false);
  });
});

describe('setDocTitleInMd', () => {
  it('首行已是标题 → 原位替换', () => {
    expect(setDocTitleInMd('# 旧\n正文', '新')).toBe('# 新\n正文');
  });

  it('首行是正文 → 文首补一行标题', () => {
    expect(setDocTitleInMd('正文', '新')).toBe('# 新\n正文');
  });

  it('空正文 / 空标题：补「# 未命名文档」', () => {
    expect(setDocTitleInMd('', '')).toBe('# 未命名文档\n');
  });

  it('frontmatter 保留在前，标题只动正文部分', () => {
    expect(setDocTitleInMd('---\na: b\n---\n# 旧\n正文', '新')).toBe('---\na: b\n---\n# 新\n正文');
    expect(setDocTitleInMd('---\na: b\n---\n正文', '新')).toBe('---\na: b\n---\n# 新\n正文');
  });

  it('CRLF 归一成 LF；不改原字符串', () => {
    const src = '# 旧\r\n正文';
    expect(setDocTitleInMd(src, '新')).toBe('# 新\n正文');
    expect(src).toBe('# 旧\r\n正文');
  });
});
