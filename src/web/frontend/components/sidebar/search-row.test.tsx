/**
 * @vitest-environment jsdom
 */
// 侧栏搜索行（#278）：有输入才出现清空钮；点击 / Esc 都清空，点击后焦点留在输入框。
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import SearchRow from './search-row.js';

const renderRow = (kw: string) => {
  const onKw = vi.fn();
  const { container } = render(<SearchRow kw={kw} onKw={onKw} matchCount={4} onAddMenu={() => {}} />);
  const input = container.querySelector('.searchrow input') as HTMLInputElement;
  return { onKw, input };
};

describe('SearchRow 清空搜索', () => {
  it('无关键词：不出现清空钮', () => {
    renderRow('');
    expect(screen.queryByRole('button', { name: '清空搜索' })).toBeNull();
  });

  it('有关键词：出现清空钮，点击清空并保持输入焦点', () => {
    const { onKw, input } = renderRow('mn');
    const btn = screen.getByRole('button', { name: '清空搜索' });
    input.focus();
    fireEvent.mouseDown(btn);
    fireEvent.click(btn);
    expect(onKw).toHaveBeenCalledWith('');
    expect(document.activeElement).toBe(input);
  });

  it('纯空格也算有输入（模型 trim 后为空查询，但仍应能一键清空）', () => {
    renderRow('   ');
    expect(screen.getByRole('button', { name: '清空搜索' })).toBeInTheDocument();
  });

  it('有输入时显示命中数', () => {
    renderRow('mn');
    expect(screen.getByText('4 个匹配')).toBeInTheDocument();
  });

  it('Esc 仍清空', () => {
    const { onKw, input } = renderRow('mn');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onKw).toHaveBeenCalledWith('');
  });
});

describe('SearchRow 收起全部 topic（#293）', () => {
  it('提供 onCollapseAll 时出现竖向双箭头按钮，点击触发；不再有命名空间详情入口', () => {
    const onCollapseAll = vi.fn();
    const { container } = render(
      <SearchRow kw="" onKw={() => {}} matchCount={0} onAddMenu={() => {}} onCollapseAll={onCollapseAll} />,
    );
    const btn = screen.getByRole('button', { name: '收起全部 topic' });
    expect(btn).toHaveAttribute('title', '收起全部 topic');
    expect(btn).toHaveClass('iconbtn', 'collapse-all');
    expect(container.querySelector('.iconbtn svg')).not.toBeNull();
    fireEvent.click(btn);
    expect(onCollapseAll).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: '命名空间详情' })).toBeNull();
  });

  it('不提供 onCollapseAll 时不渲染该按钮', () => {
    const { container } = render(<SearchRow kw="" onKw={() => {}} matchCount={0} onAddMenu={() => {}} />);
    expect(container.querySelector('.iconbtn.collapse-all')).toBeNull();
  });
});
