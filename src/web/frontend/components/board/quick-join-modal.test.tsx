/**
 * @vitest-environment jsdom
 */
// #305 快速加入某个组：已在的组预勾选且不可取消、只发新勾选组的 assign；
// 一个都没成功时留在弹窗里，不假装成功。
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import QuickJoinModal from './quick-join-modal.js';
import { ToastProvider } from '../toast/index.js';

const BOARDS = [
  { id: 'b_in', key: 'group/in', name: '已加入的组', desc: '当前仓库已在此组', repos: [{ key: 'k/alpha' }] },
  { id: 'b_a', key: 'group/a', name: '前端组', desc: '前端相关', repos: [] },
  { id: 'b_b', key: 'group/b', name: '工具组', desc: '', repos: [{ key: 'k/beta' }] },
];

function stubFetch(fail = false) {
  const calls: { url: string; method: string; body: any }[] = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init && init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), method: init?.method || 'GET', body });
    if (fail) {
      return { ok: true, json: async () => ({ ok: false, error: '看板不存在' }) } as any;
    }
    return { ok: true, json: async () => ({ ok: true, data: { ok: true } }) } as any;
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

function setup(boards = BOARDS) {
  const onClose = vi.fn();
  const onDone = vi.fn(async () => {});
  const view = render(
    <ToastProvider>
      <QuickJoinModal source={{ key: 'k/alpha', name: 'alpha' }} boards={boards} onClose={onClose} onDone={onDone} />
    </ToastProvider>,
  );
  const boxes = Array.from(view.container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  return { onClose, onDone, boxes, view };
}

describe('QuickJoinModal 快速加入组', () => {
  let calls: { url: string; method: string; body: any }[] = [];

  beforeEach(() => {
    calls = stubFetch();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('列出全部组：已在的组预勾选且不可取消；没勾选不能提交', () => {
    const { boxes, view } = setup();
    expect(boxes).toHaveLength(3);
    expect(boxes[0]!).toBeChecked();
    expect(boxes[0]!).toBeDisabled();
    expect(view.container.textContent).toContain('已在组内');
    expect(boxes[1]!).not.toBeChecked();
    expect(screen.getByRole('button', { name: /加入（0 个组）/ })).toBeDisabled();
  });

  it('提交：只给新勾选的组发 assign → 刷新并关闭；连点只发一次', async () => {
    const { boxes, onClose, onDone } = setup();
    fireEvent.click(boxes[1]!);
    fireEvent.click(boxes[2]!);
    const btn = screen.getByRole('button', { name: /加入（2 个组）/ });
    fireEvent.click(btn);
    fireEvent.click(btn);

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(calls.map((c) => c.body)).toEqual([
      { id: 'k/alpha', board: 'b_a' },
      { id: 'k/alpha', board: 'b_b' },
    ]);
    expect(calls.every((c) => c.url === '/api/boards/assign' && c.method === 'POST')).toBe(true);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('已加入看板：前端组、工具组')).toBeInTheDocument();
  });

  it('全部失败：弹窗保持打开、只提示错误、不 refresh 不关闭', async () => {
    calls = stubFetch(true);
    const { boxes, onClose, onDone } = setup();
    fireEvent.click(boxes[1]!);
    fireEvent.click(screen.getByRole('button', { name: /加入（1 个组）/ }));

    expect(await screen.findByText(/加入失败：看板不存在/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('没有分组：给出「先建组」提示，提交按钮不可用', () => {
    const { view } = setup([]);
    expect(view.container.textContent).toContain('还没有分组');
    expect(screen.getByRole('button', { name: /加入（0 个组）/ })).toBeDisabled();
  });

  it('搜索按名称 / 描述过滤分组', () => {
    const { view } = setup();
    fireEvent.change(screen.getByLabelText('搜索分组'), { target: { value: '工具' } });
    expect(view.container.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    expect(view.container.textContent).toContain('工具组');
    expect(view.container.textContent).not.toContain('前端组');
  });
});
