/**
 * @vitest-environment jsdom
 */
// ToolActsBar 上下文项 API（#334）：钉住三件事——上下文项排在编排收纳项之前、
// 点完即关、空收纳时不误报「没有收纳的工具」；外加 contextLabel 的分组语义与其它 kind 的回归。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import ToolActsBar from './bar.js';

const openMore = () => fireEvent.click(screen.getByRole('button', { name: /更多/ }));
const menuItems = () => screen.getAllByRole('menuitem').map((b) => (b.textContent || '').trim());

beforeEach(() => {
  localStorage.clear();
});

describe('ToolActsBar contextItems（#334）', () => {
  it('没有上下文项：菜单只有编排收纳项', () => {
    render(<ToolActsBar kind="repos" />);
    openMore();
    expect(menuItems()).toEqual(['分组管理', '参考仓库管理', '导入导出', '自定义工具栏…']);
  });

  it('有上下文项：排在收纳项之前，点一次回调一次且菜单关闭', () => {
    const onPick = vi.fn();
    render(<ToolActsBar kind="repos" contextItems={[{ label: '添加成员', onPick }]} />);
    openMore();
    const items = menuItems();
    expect(items[0]).toBe('添加成员');
    expect(items.indexOf('添加成员')).toBeLessThan(items.indexOf('分组管理'));
    fireEvent.click(screen.getByRole('menuitem', { name: '添加成员' }));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('空项（false / null）不渲染', () => {
    render(<ToolActsBar kind="repos" contextItems={[false, null, { label: '刷新状态', onPick: () => {} }]} />);
    openMore();
    const items = menuItems();
    expect(items).toContain('刷新状态');
    expect(items).toHaveLength(5);
  });

  it('收纳项全被编排上栏：只剩上下文项，不报空态', () => {
    localStorage.setItem('nx-kv-tb-repos', JSON.stringify([
      { id: 'add', visible: true },
      { id: 'queues', visible: true },
      { id: 'boards', visible: true },
      { id: 'refs', visible: true },
      { id: 'transfer', visible: true },
      { id: 'more', visible: true },
    ]));
    render(<ToolActsBar kind="repos" contextItems={[{ label: '添加成员', onPick: () => {} }]} />);
    openMore();
    expect(screen.queryByText('没有收纳的工具——可在编排里把按钮收入更多')).not.toBeInTheDocument();
    expect(menuItems()).toEqual(['添加成员', '自定义工具栏…']);
  });

  it('contextLabel：上下文区带小标题，并作为 menu 里的 group 暴露', () => {
    render(<ToolActsBar kind="repos" contextLabel="本组" contextItems={[{ label: '导出 VSCode 工作区…', onPick: () => {} }]} />);
    openMore();
    expect(screen.getByText('本组')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '本组' })).toBeInTheDocument();
  });

  it('contextLabel：不传时分组不带可访问名', () => {
    render(<ToolActsBar kind="repos" contextItems={[{ label: '导出 VSCode 工作区…', onPick: () => {} }]} />);
    openMore();
    expect(screen.queryByText('本组')).not.toBeInTheDocument();
    expect(screen.getByRole('group')).not.toHaveAttribute('aria-label');
  });

  it('contextLabel：有标题但没有上下文项时不渲染', () => {
    render(<ToolActsBar kind="repos" contextLabel="本组" />);
    openMore();
    expect(screen.queryByText('本组')).not.toBeInTheDocument();
  });
});

describe('其它 kind 不传 contextItems：菜单原样（回归）', () => {
  it('task 页：菜单只有编排收纳项', () => {
    render(<ToolActsBar kind="task" />);
    openMore();
    expect(menuItems()).toEqual([
      '源码模式', '插入图片', '添加附件', '导入', '存草稿', '任务链', '克隆任务', 'Fork 任务', '转为草稿',
      '标为完成', '回收站', '取消任务', '评论', '删除', '预览提示词', '进程', '原文', '快捷键', '自定义工具栏…',
    ]);
  });

  it('doc 页：菜单只有编排收纳项', () => {
    render(<ToolActsBar kind="doc" />);
    openMore();
    expect(menuItems()).toEqual(['源码模式', '重命名', '删除', '文字列表', '自定义工具栏…']);
  });
});
