/**
 * @vitest-environment jsdom
 */
// 插件工具区动作（toolbar 生命周期点）的前端渲染面：动作出现在「更多」菜单里、
// 点击后调插件自己的 rpc。fetch 被桩掉（/api/plugins/toolbar 与 /api/plugins/rpc）。
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import ToolActsBar from './bar.js';
import { ToastProvider } from '../toast/index.js';

const PLUGIN_ACTION = {
  id: 'ade:claim',
  pluginId: 'ade',
  pluginName: 'ADE',
  label: '领取任务',
  description: '去 Orca 领个活',
  icon: 'refresh',
  scopes: ['topic', 'task'],
  rpc: 'claim',
};

/** fetch 桩：工具区动作列表 + 插件 rpc。 */
function stubFetch() {
  const calls: { url: string; body: any }[] = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init && init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), body });
    const data = String(url).includes('/api/plugins/toolbar')
      ? { actions: [PLUGIN_ACTION], warnings: [] }
      : { message: '已领取' };
    return { ok: true, json: async () => ({ ok: true, data }) } as any;
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

describe('插件工具区动作', () => {
  let calls: { url: string; body: any }[] = [];

  beforeEach(() => {
    calls = stubFetch();
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('动作出现在「更多」菜单里（默认收在更多，不占工具栏）', async () => {
    render(
      <ToastProvider>
        <ToolActsBar kind="dir" />
      </ToastProvider>,
    );

    // 动作是异步取回的：先有「更多」按钮，取回后才出现动作项。
    fireEvent.click(await screen.findByRole('button', { name: /更多/ }));
    expect(await screen.findByText('领取任务')).toBeInTheDocument();
    // 动作默认在「更多」里，不直接占工具栏。
    expect(screen.queryByRole('button', { name: '领取任务' })).not.toBeInTheDocument();
  });

  it('点击动作：调插件的 rpc（pluginId + rpc 方法名），结果用 toast 提示', async () => {
    render(
      <ToastProvider>
        <ToolActsBar kind="dir" />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /更多/ }));
    fireEvent.click(await screen.findByText('领取任务'));

    await waitFor(() => {
      const rpc = calls.find((c) => c.url.includes('/api/plugins/rpc'));
      expect(rpc).toBeTruthy();
      expect(rpc!.body.pluginId).toBe('ade');
      expect(rpc!.body.method).toBe('claim');
      expect(rpc!.body.params).toEqual({});
    });
    expect(await screen.findByText('已领取')).toBeInTheDocument();
  });

  it('rpc 失败：提示错误信息，不抛异常', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/plugins/toolbar')) {
          return { ok: true, json: async () => ({ ok: true, data: { actions: [PLUGIN_ACTION] } }) } as any;
        }
        return { ok: false, json: async () => ({ ok: false, error: '插件炸了' }) } as any;
      }),
    );
    render(
      <ToastProvider>
        <ToolActsBar kind="dir" />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /更多/ }));
    fireEvent.click(await screen.findByText('领取任务'));
    expect(await screen.findByText('插件炸了')).toBeInTheDocument();
  });
});

describe('按实例隐藏（hide）', () => {
  beforeEach(() => {
    stubFetch();
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // #375：「移出本组」默认在 repos-row 的「更多」里；hide 后本实例不再出现（其他实例不受影响）
  it('hide 的项不进「更多」菜单，未隐藏的同菜单项照常出现', async () => {
    render(
      <ToastProvider>
        <ToolActsBar kind="repos-row" hide={{ unbind: true }} />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /更多/ }));
    expect(await screen.findByText('对齐 remote')).toBeInTheDocument();
    expect(screen.queryByText('移出本组')).not.toBeInTheDocument();
  });

  it('不传 hide 时，默认收纳项照常出现在「更多」里', async () => {
    render(
      <ToastProvider>
        <ToolActsBar kind="repos-row" />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /更多/ }));
    expect(await screen.findByText('移出本组')).toBeInTheDocument();
  });
});

// #383：页头「管理 ▾」、行内纯图标「⋯」——三层容器各自有名，菜单首行说明作用域
describe('仓库页工具区文案与菜单结构（#383）', () => {
  beforeEach(() => {
    stubFetch();
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('页头 kind=repos：more 叫「管理」，菜单首行「全局 · 不随分组变化」，底部入口是编排本页工具区', async () => {
    render(
      <ToastProvider>
        <ToolActsBar kind="repos" titles={{ more: '管理：分组管理 / 参考仓库管理 / 导入导出' }} />
      </ToastProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /管理/ }));
    expect(await screen.findByText('全局 · 不随分组变化')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /分组管理/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /编排本页工具区/ })).toBeInTheDocument();
    // 页头不再出现「更多」文案
    expect(screen.queryByRole('button', { name: /更多/ })).not.toBeInTheDocument();
  });

  it('行内 kind=repos-row：⋯ 是纯图标（aria-label 取 titles.more），删除带危险色且排在分隔线后', async () => {
    render(
      <ToastProvider>
        <ToolActsBar
          kind="repos-row"
          titles={{ more: '行内操作：demo' }}
          moreHeading="行内操作 · demo"
        />
      </ToastProvider>,
    );
    // 默认：编辑 / 打开 / ⋯ 都在栏上；编辑与 ⋯ 是固定位，「打开」可自定义显隐
    expect(screen.getByRole('button', { name: /编辑/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /打开/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '行内操作：demo' }));
    expect(await screen.findByText('行内操作 · demo')).toBeInTheDocument();
    const del = screen.getByRole('menuitem', { name: /删除/ });
    expect(del.className).toContain('danger');
    expect(screen.getByText('固定位 编辑 · ⋯')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /编排行内工具区/ })).toBeInTheDocument();
  });
});
