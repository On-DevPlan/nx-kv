// 附件嵌入纯函数单测（vitest 车道 · colocated）。语法口径的**唯一实现**在此，
// 这里钉：判定收窄（URL/路径不算附件）、切段、去重与生成语法。
import { describe, expect, it } from 'vitest';
import { appendEmbed, attachmentIds, attachmentRefs, embedMarkdown, looksLikeFileId, parseEmbeds, stripEmbeds } from './attach.js';

const ID_A = 'a'.repeat(32);
const ID_B = 'b'.repeat(32);

describe('looksLikeFileId', () => {
  it('16+ 位 hex 认，带可选扩展名认，15 位不认', () => {
    expect(looksLikeFileId(ID_A)).toBe(true);
    expect(looksLikeFileId('abcdef0123456789')).toBe(true);
    expect(looksLikeFileId(`${ID_A}.png`)).toBe(true);
    expect(looksLikeFileId('ABCDEF0123456789')).toBe(true);
    expect(looksLikeFileId('abcdef012345678')).toBe(false);
    expect(looksLikeFileId(`${ID_A}.toolongext`)).toBe(false);
  });

  it('URL / 站点路径 / 相对路径一律不认（判定刻意收窄）', () => {
    expect(looksLikeFileId('https://example.com/a.png')).toBe(false);
    expect(looksLikeFileId('/site/a.png')).toBe(false);
    expect(looksLikeFileId('./a.png')).toBe(false);
    expect(looksLikeFileId('')).toBe(false);
    expect(looksLikeFileId(null)).toBe(false);
  });
});

describe('parseEmbeds', () => {
  it('图片与文件链接切出对应段，前后文字保留', () => {
    expect(parseEmbeds(`看![截图](${ID_A})和[文档](${ID_B})`)).toEqual([
      { type: 'text', value: '看' },
      { type: 'image', alt: '截图', id: ID_A, raw: `![截图](${ID_A})` },
      { type: 'text', value: '和' },
      { type: 'file', alt: '文档', id: ID_B, raw: `[文档](${ID_B})` },
    ]);
  });

  it('普通链接（URL 目标）不算嵌入，整段按纯文本返回', () => {
    expect(parseEmbeds('[官网](https://example.com)')).toEqual([
      { type: 'text', value: '[官网](https://example.com)' },
    ]);
  });

  it('空输入返回空数组', () => {
    expect(parseEmbeds('')).toEqual([]);
    expect(parseEmbeds(null)).toEqual([]);
  });

  it('全局正则不泄漏 lastIndex：连续调用结果一致', () => {
    const once = parseEmbeds(`![x](${ID_A})`);
    expect(parseEmbeds(`![x](${ID_A})`)).toEqual(once);
  });
});

describe('attachmentIds / attachmentRefs', () => {
  it('id 去重保序', () => {
    expect(attachmentIds(`[一](${ID_A})[二](${ID_B})[三](${ID_A})`)).toEqual([ID_A, ID_B]);
  });

  it('同一 id 取首次出现的说明与类型', () => {
    expect(attachmentRefs(`![首图](${ID_A})再看[文档](${ID_A})`)).toEqual([
      { id: ID_A, kind: 'image', alt: '首图' },
    ]);
    expect(attachmentRefs(`[纯文件](${ID_B})`)).toEqual([{ id: ID_B, kind: 'file', alt: '纯文件' }]);
  });
});

describe('embedMarkdown / appendEmbed / stripEmbeds', () => {
  it('生成语法：图片用 !，名字剥中括号；无 id 返回空串', () => {
    expect(embedMarkdown({ name: '报告[终].md', id: ID_A, kind: 'image' })).toBe(`![报告终.md](${ID_A})`);
    expect(embedMarkdown({ name: '报告.md', id: ID_A })).toBe(`[报告.md](${ID_A})`);
    expect(embedMarkdown({ id: ID_A })).toBe(`[${ID_A}](${ID_A})`);
    expect(embedMarkdown({ name: '没id' })).toBe('');
  });

  it('appendEmbed：文件紧接一行，图片留空行（块级语法不与上段粘连）', () => {
    expect(appendEmbed('正文', '')).toBe('正文');
    expect(appendEmbed('', '[x](id)')).toBe('[x](id)');
    expect(appendEmbed('正文', '[x](id)')).toBe('正文\n[x](id)');
    expect(appendEmbed('正文', '![x](id)')).toBe('正文\n\n![x](id)');
    expect(appendEmbed('正文\n\n', '![x](id)')).toBe('正文\n\n![x](id)');
    expect(appendEmbed('正文\n', '![x](id)')).toBe('正文\n\n![x](id)');
  });

  it('stripEmbeds 只留纯文字，空白折叠', () => {
    expect(stripEmbeds(`文A ![图](${ID_A})\n文B [链](${ID_B})  结尾`)).toBe('文A 文B 结尾');
  });
});
