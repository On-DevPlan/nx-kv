// 交付正文排版单测（vitest 车道 · colocated）。口径：instruction 自包含正文
// （coversBody）时替掉正文块；否则「正文 + 收尾指令」两段；统一两格缩进。
import { describe, expect, it } from 'vitest';
import { deliveryBodyText, deliveryPlainText } from './delivery-text.js';

describe('deliveryBodyText', () => {
  it('coversBody：直接替掉正文块（正文不出现两遍）', () => {
    expect(deliveryBodyText({ task: { text: '正文' }, instruction: '收尾指令', coversBody: true })).toBe(
      '  收尾指令',
    );
  });

  it('不自包含：正文 + 收尾指令两段', () => {
    expect(deliveryBodyText({ task: { text: '正文' }, instruction: '收尾' })).toBe(
      '  正文\n  ── 收尾指令 ──\n  收尾',
    );
  });

  it('多行正文整体缩进；无 instruction 只出正文', () => {
    expect(deliveryBodyText({ task: { text: 'a\nb' } })).toBe('  a\n  b');
    expect(deliveryBodyText({ task: { text: '正文' } })).toBe('  正文');
  });

  it('空载荷返回空缩进行', () => {
    expect(deliveryBodyText(null)).toBe('  ');
    expect(deliveryBodyText(undefined)).toBe('  ');
  });
});

describe('deliveryPlainText', () => {
  it('去两格缩进（面板 <pre> 用）', () => {
    expect(deliveryPlainText({ task: { text: 'a\nb' }, instruction: '收尾' })).toBe(
      'a\nb\n── 收尾指令 ──\n收尾',
    );
  });
});
