/**
 * @vitest-environment jsdom
 */
// Pager 多用例组件测试（vitest 车道 · __tests__）：翻页按钮的可用性、
// 文案口径与 onPage 回调。分页逻辑 usePager 是 hook，控件这里只测渲染面。
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import Pager from '../pager.js';

const click = (label: string) => fireEvent.click(screen.getByRole('button', { name: label }));

describe('Pager', () => {
  it('只有一页：不渲染翻页按钮，只报总数', () => {
    render(<Pager page={0} pageCount={1} total={7} />);
    expect(screen.getByText('共 7 条')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('多页：页码文案如实标出，首页禁用上一页', () => {
    render(<Pager page={0} pageCount={3} total={25} />);
    expect(screen.getByText('第 1/3 页 · 共 25 条')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上一页' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下一页' })).toBeEnabled();
  });

  it('翻页回调：下一页给 page+1，末页禁用下一页', () => {
    const onPage = vi.fn();
    const { rerender } = render(<Pager page={0} pageCount={3} total={25} onPage={onPage} />);
    click('下一页');
    expect(onPage).toHaveBeenCalledWith(1);
    rerender(<Pager page={2} pageCount={3} total={25} onPage={onPage} />);
    expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled();
    click('上一页');
    expect(onPage).toHaveBeenLastCalledWith(1);
  });

  it('unit 自定义：文案跟着换', () => {
    render(<Pager page={0} pageCount={1} total={4} unit="个任务" />);
    expect(screen.getByText('共 4 个任务')).toBeInTheDocument();
  });

  it('onPage 缺省：按钮点了不炸', () => {
    render(<Pager page={0} pageCount={2} total={5} />);
    expect(() => click('下一页')).not.toThrow();
  });
});
