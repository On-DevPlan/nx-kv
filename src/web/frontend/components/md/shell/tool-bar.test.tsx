/**
 * @vitest-environment jsdom
 */
// 插件工具区动作（toolbar 生命周期点）在**任务编辑页**的渲染面：
// 动作出现在 ToolBar 的「更多」菜单里，点击后调插件自己的 rpc。
// （主题页那一处由 ./bar.test.tsx 覆盖；两处共用同一份模块表与编排。）
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import ToolBar from './tool-bar.js';
import { ToastProvider } from '../../toast/index.js';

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

describe('任务编辑页：插件工具区动作', () => {
  let calls: { url: string; body: any }[] = [];

  beforeEach(() => {
    calls = [];
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init && init.body ? JSON.parse(String(init.body)) : null;
        calls.push({ url: String(url), body });
        const data = String(url).includes('/api/plugins/toolbar')
          ? { actions: [PLUGIN_ACTION], warnings: [] }
          : { message: '已领取' };
        return { ok: true, json: async () => ({ ok: true, data }) } as any;
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('动作出现在任务页「更多」里；点击调插件 rpc（带任务上下文）', async () => {
    render(
      <ToastProvider>
        <ToolBar pluginCtx={{ location: { taskId: '42' } }} />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /更多/ }));
    fireEvent.click(await screen.findByText('领取任务'));

    await waitFor(() => {
      const rpc = calls.find((c) => c.url.includes('/api/plugins/rpc'));
      expect(rpc).toBeTruthy();
      expect(rpc!.body.pluginId).toBe('ade');
      expect(rpc!.body.method).toBe('claim');
      // 页面上下文透传（任务号在这里）
      expect(rpc!.body.ctx.location.taskId).toBe('42');
    });
    expect(await screen.findByText('已领取')).toBeInTheDocument();
  });
});
