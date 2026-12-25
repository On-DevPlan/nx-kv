/**
 * @vitest-environment jsdom
 */
// #292 快速成组：源仓库预勾选且不可取消、只列开发仓库、提交 = 建组 + 逐个 assign + 同步队列；
// 同名冲突时留在弹窗里（不关），不假装成功。
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import QuickGroupModal from './quick-group-modal.js';
import { ToastProvider } from '../toast/index.js';

const REPOS = [
  { key: 'k/alpha', name: 'alpha', path: 'D:/code/alpha', type: 'dev' },
  { key: 'k/beta', name: 'beta', path: 'D:/code/beta', type: 'dev' },
  { key: 'k/ref', name: 'ref', path: 'D:/code/ref', type: 'ref' },
];

function stubFetch(conflict = false) {
  const calls: { url: string; method: string; body: any }[] = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init && init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), method: init?.method || 'GET', body });
    if (String(url) === '/api/boards' && conflict) {
      return { ok: true, json: async () => ({ ok: false, error: '同名看板已存在: 前端' }) } as any;
    }
    const data = String(url) === '/api/boards' ? { id: 'b_new', key: 'group/front', name: body.name } : { ok: true };
    return { ok: true, json: async () => ({ ok: true, data }) } as any;
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

function setup() {
  const onClose = vi.fn();
  const onDone = vi.fn(async () => {});
  const view = render(
    <ToastProvider>
      <QuickGroupModal source={{ key: 'k/alpha', name: 'alpha' }} repos={REPOS} onClose={onClose} onDone={onDone} />
    </ToastProvider>,
  );
  const boxes = Array.from(view.container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  const name = view.container.querySelector<HTMLInputElement>('#qg-name')!;
  return { onClose, onDone, boxes, name, view };
}

describe('QuickGroupModal 快速成组', () => {
  let calls: { url: string; method: string; body: any }[] = [];

  beforeEach(() => {
    calls = stubFetch();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('只列开发仓库；源仓库预勾选且不可取消；没填名字不能提交', () => {
    const { boxes, view } = setup();
    expect(boxes).toHaveLength(2);
    expect(view.container.textContent).not.toContain('ref');
    expect(boxes[0]!).toBeChecked();
    expect(boxes[0]!).toBeDisabled();
    expect(boxes[1]!).not.toBeChecked();
    expect(screen.getByRole('button', { name: /成组（1 个仓库）/ })).toBeDisabled();
  });

  it('提交：建组 → 逐仓库 assign → 同步队列 → 刷新并关闭；连点只建一次', async () => {
    const { boxes, name, onClose, onDone } = setup();
    fireEvent.change(name, { target: { value: '前端' } });
    fireEvent.click(boxes[1]!);
    const btn = screen.getByRole('button', { name: /成组（2 个仓库）/ });
    fireEvent.click(btn);
    fireEvent.click(btn);

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(calls.filter((c) => c.url === '/api/boards')).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: '/api/boards', method: 'POST', body: { name: '前端' } });
    const assigns = calls.filter((c) => c.url === '/api/boards/assign');
    expect(assigns.map((c) => c.body)).toEqual([
      { id: 'k/alpha', board: 'b_new' },
      { id: 'k/beta', board: 'b_new' },
    ]);
    expect(calls.some((c) => c.url === '/api/localtask/queues/sync' && c.method === 'POST')).toBe(true);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('已建看板「前端」并加入 2 个仓库')).toBeInTheDocument();
  });

  it('同名冲突：弹窗保持打开、只提示错误、不 refresh 不关闭', async () => {
    calls = stubFetch(true);
    const { name, onClose, onDone } = setup();
    fireEvent.change(name, { target: { value: '前端' } });
    fireEvent.click(screen.getByRole('button', { name: /成组（1 个仓库）/ }));

    expect(await screen.findByText('同名看板已存在: 前端')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
  });
});
