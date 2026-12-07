/**
 * @vitest-environment jsdom
 */
// StatusTag 渲染层测试（vitest 车道 · colocated）。纯函数口径已有
// tests/unit/status-tag.test.mjs 钉住，这里补 RTL：真实 DOM 出的类名 / 文案 / title。
// 注意：screen.getByText 是全 body 查询，同一文案一条用例只 render 一次，
// 否则会撞「multiple elements found」。
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import StatusTag, { statusShort, statusTone } from './index.js';
import type { StatusRow } from './model.js';

/** 渲染一次并返回药丸元素（不重复渲染同一文案，别和 screen 查询打架）。 */
const tag = (t: StatusRow | null, short = false, className?: string) => {
  const { container } = render(<StatusTag t={t} short={short} className={className} />);
  return container.firstElementChild!;
};

describe('StatusTag 渲染', () => {
  it('全称模式：文案走同构词表，类名带语义色调', () => {
    const el = tag({ status: 'claimed' });
    expect(el).toHaveClass('tstat', 'tstat-doing');
    expect(screen.getByText('已领取')).toBeInTheDocument();
  });

  it('short 模式：单字徽标 + title 自动补全称', () => {
    const el = tag({ status: 'pending' }, true);
    expect(el).toHaveTextContent('等');
    expect(el).toHaveAttribute('title', '待领取');
  });

  it('软删 / 迁出 / 取消 → gone 色调；软删文案「已删除」', () => {
    const deleted = tag({ status: 'done', deletedAt: '2026-01-01' });
    expect(deleted).toHaveClass('tstat-gone');
    expect(deleted).toHaveTextContent('已删除');
    expect(tag({ status: 'claimed', migratedTo: 't2' })).toHaveTextContent('已迁移');
    expect(tag({ status: 'cancelled' })).toHaveClass('tstat-gone');
  });

  it('short 的软删：单字「档」+ title 补文案', () => {
    const el = tag({ status: 'done', deletedAt: '2026-01-01' }, true);
    expect(el).toHaveTextContent('档');
    expect(el).toHaveAttribute('title', '已删除');
  });

  it('未知状态：色调归 pending、文案原样显示（不盖真值）', () => {
    const el = tag({ status: 'weird-state' });
    expect(el).toHaveClass('tstat-pending');
    expect(el).toHaveTextContent('weird-state');
  });

  it('className 只附尺寸类；全称模式不写 title', () => {
    const el = tag({ status: 'done' }, false, 'text-xs');
    expect(el).toHaveClass('tstat-done', 'text-xs');
    expect(el).not.toHaveAttribute('title');
  });

  it('model 导出：statusTone(null)=gone，statusShort 按色调给单字', () => {
    expect(statusTone(null)).toBe('gone');
    expect(statusShort({ status: 'done' })).toBe('完');
  });
});
