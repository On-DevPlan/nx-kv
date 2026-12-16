/**
 * @vitest-environment jsdom
 */
// 评论 / 反馈编辑页 dock（#383）：tab 集合与任务正文编辑器一致——附件 / check /
// 反馈 / 插件区块；反馈 tab 在编辑页里只读（不给会叠开第二个编辑页的动作）。
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ComposeDockPanel, ComposeStatusBar } from './composer-dock.js';
import type { ComposeTaskCtx } from './composer-dock.js';
import type { DockState } from '../../../page/dir/task-dock.js';

function dockOf(over: Partial<DockState> = {}): DockState {
  return {
    dockOpen: true,
    setDockOpen: () => {},
    dockTab: 'attach',
    setDockTab: () => {},
    dockH: 176,
    dockHRef: { current: 176 },
    dockRef: { current: null },
    dockMax: false,
    setDockMax: () => {},
    dockPrevHRef: { current: 176 },
    showDockTab: () => {},
    onDockDragStart: () => {},
    toggleDockMax: () => {},
    ...over,
  };
}

const ctx = (over: Partial<ComposeTaskCtx> = {}): ComposeTaskCtx => ({
  taskId: '7',
  topicKey: 'demo-key',
  topic: { key: 'demo-key', name: 'demo' },
  taskRow: { id: 7, text: '# 任务', status: 'done', completedAt: '2026-12-16 10:00:00', roundSummary: '## 总结\n\n- 做完了' },
  app: {},
  canShowGoalLog: true,
  goalLog: {
    busy: false,
    error: '',
    data: {
      count: 1,
      duration: '1m',
      entries: [{ checkedAt: '2026-12-16 10:01:00', reached: true, elapsedSec: 61, remainingSec: 0, summary: '最后一轮' }],
    },
  },
  ackHtml: '<h2>总结</h2><ul><li>做完了</li></ul>',
  ...over,
});

describe('评论 / 反馈编辑页底部 dock', () => {
  it('tab 集合与任务正文编辑器一致：附件 / check / 反馈 / 插件区块', () => {
    const plugins = [
      { id: 'dir-annotate:requirements', segment: 'plugin:dir-annotate:requirements', pluginId: 'dir-annotate', pluginName: '目录批注', localId: 'requirements', label: '目录要求', tag: 'requirements', order: 20, ui: { panel: 'requirements', title: '目录要求' } },
      { id: 'skill-ref:skills', segment: 'plugin:skill-ref:skills', pluginId: 'skill-ref', pluginName: '技能引用', localId: 'skills', label: '技能引用', tag: 'skills', order: 30, ui: { panel: 'skill-picker', title: '技能引用' } },
    ];
    render(<ComposeDockPanel dock={dockOf()} attachments={[]} onRemove={() => {}} onAddFile={() => {}} taskCtx={ctx()} plugins={plugins} />);
    const labels = screen.getAllByRole('tab').map((el) => el.textContent?.trim());
    expect(labels).toEqual(['附件', 'check1', '反馈', '目录要求', '技能引用']);
  });

  it('check tab 渲染来源任务的逐轮日志（与任务页同一份内容）', () => {
    render(<ComposeDockPanel dock={dockOf({ dockTab: 'check' })} attachments={[]} onRemove={() => {}} onAddFile={() => {}} taskCtx={ctx()} />);
    expect(screen.getByText(/时间目标 1m/)).toBeInTheDocument();
    expect(screen.getByText(/最后一轮/)).toBeInTheDocument();
    expect(document.querySelectorAll('.mdw-goal-log-row')).toHaveLength(1);
  });

  it('反馈 tab 只读展示完成总结，不给「反馈 / 去最新一轮」动作', () => {
    render(<ComposeDockPanel dock={dockOf({ dockTab: 'feedback' })} attachments={[]} onRemove={() => {}} onAddFile={() => {}} taskCtx={ctx()} />);
    expect(document.querySelector('.mdw-review')).toBeTruthy();
    expect(document.querySelector('.mdw-review-sum')?.textContent).toContain('做完了');
    expect(document.querySelectorAll('.mdw-review-acts')).toHaveLength(0);
  });

  it('记下的 tab 这次不在集合里（换任务 / 插件停用）→ 落回附件', () => {
    render(<ComposeDockPanel dock={dockOf({ dockTab: 'plugin:gone:x' })} attachments={[]} onRemove={() => {}} onAddFile={() => {}} taskCtx={ctx()} />);
    expect(document.querySelector('.mdw-dock-tab.is-on')?.textContent?.trim()).toBe('附件');
    expect(screen.getByText(/还没有附件/)).toBeInTheDocument();
  });

  it('没有来源任务时退回只有附件 tab（评论页不因定位缺失而崩）', () => {
    render(<ComposeDockPanel dock={dockOf()} attachments={[]} onRemove={() => {}} onAddFile={() => {}} taskCtx={null} />);
    expect(screen.getAllByRole('tab').map((el) => el.textContent?.trim())).toEqual(['附件']);
  });

  it('状态栏：每个 tab 都有入口，另有任务状态与 Ctrl+S 提示', () => {
    render(<ComposeStatusBar dock={dockOf()} count={0} taskCtx={ctx()} />);
    expect(screen.getByText('附件')).toBeInTheDocument();
    expect(screen.getByText('check')).toBeInTheDocument();
    expect(screen.getByText('反馈')).toBeInTheDocument();
    expect(screen.getByText('已完成')).toBeInTheDocument();
    expect(screen.getByText('Ctrl+S 提交')).toBeInTheDocument();
  });

  it('check 还没有记录时也显示 0（任务页同口径，不因 0 把角标吞掉）', () => {
    const zero = ctx({ goalLog: { busy: false, error: '', data: null } });
    render(<ComposeDockPanel dock={dockOf()} attachments={[]} onRemove={() => {}} onAddFile={() => {}} taskCtx={zero} />);
    expect(screen.getAllByRole('tab').map((el) => el.textContent?.trim())).toEqual(['附件', 'check0', '反馈']);
    render(<ComposeStatusBar dock={dockOf()} count={2} taskCtx={zero} />);
    expect(document.querySelectorAll('.mdw-sbar-num').length).toBe(2);
  });

  it('点 check 走 onOpenCheck（顺手重读日志），其余 tab 走 showDockTab', () => {
    const calls: string[] = [];
    const dock = dockOf({ showDockTab: (t) => calls.push('show:' + t) });
    render(<ComposeDockPanel dock={dock} attachments={[]} onRemove={() => {}} onAddFile={() => {}} taskCtx={ctx()} onOpenCheck={() => calls.push('check')} />);
    fireEvent.click(screen.getByRole('tab', { name: /check/ }));
    fireEvent.click(screen.getByRole('tab', { name: '反馈' }));
    expect(calls).toEqual(['check', 'show:feedback']);
  });

  it('插件区块读取中 / 读取失败给出与任务页相同的文案', () => {
    // 记下的插件 tab 还没加载出来（entries 为空）时也要停在原地报「读取中 / 失败」，不能落回附件
    const loading = dockOf({ dockTab: 'plugin:dir-annotate:requirements' });
    const { rerender } = render(
      <ComposeDockPanel dock={loading} attachments={[]} onRemove={() => {}} onAddFile={() => {}} taskCtx={ctx()} pluginState={{ loading: true, error: '' }} />,
    );
    expect(document.querySelector('.mdw-dock-body')?.textContent).toContain('读取插件区块…');
    rerender(
      <ComposeDockPanel dock={loading} attachments={[]} onRemove={() => {}} onAddFile={() => {}} taskCtx={ctx()} pluginState={{ loading: false, error: 'boom' }} />,
    );
    expect(document.querySelector('.mdw-dock-body')?.textContent).toContain('插件区块读取失败：boom');
  });
});