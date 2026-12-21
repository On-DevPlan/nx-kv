// 评论 / 反馈编辑页的底部信息面板 + 状态栏（#382，#383 补齐其余功能项）。
//
// 外壳与任务页（page/dir/task-dock-panel.tsx + task-status-bar.tsx）同构：
// mdw-dock / mdw-sbar 类名 + useDock，tab 集合按任务页那套来——附件 / check /
// 反馈 / 插件 gettask 区块（目录要求、技能引用…）。check / 反馈两块内容直接用
// page/dir/task-dock-bits.tsx 的同一份组件，不复刻样式。
//
// 存储命名空间用 'compose'，不跟任务页的 'task' 串台。
import { Icon } from '../../icons.jsx';
import AttachBar from '../attachments/attach-bar.jsx';
import type { Attachment } from '../attachments/attach-common.js';
import { GoalLogBody, TaskReviewBody } from '../../../page/dir/task-dock-bits.js';
import { TaskPluginDockView } from '../../../page/dir/task-plugin-dock.jsx';
import type { GetTaskPluginEntry } from '../../../page/dir/task-plugin-dock.jsx';
import StatusTag from '../../status-tag/index.js';
import type { AppSlice, GoalLogState } from '../../../page/dir/task-utils.js';
import type { LocalTask, LocalTopic } from '../../../types.js';
import type { DockState } from '../../../page/dir/task-dock.js';

/** 评论 / 反馈针对的那条任务（dock 里 check / 反馈 / 插件 tab 的数据面）。 */
export interface ComposeTaskCtx {
  taskId: string;
  topicKey: string;
  topic: LocalTopic | null;
  taskRow: LocalTask | null;
  app: AppSlice;
  goalLog: GoalLogState;
  canShowGoalLog: boolean;
  /** 完成总结按正文同一套 md 渲染后的 HTML */
  ackHtml: string;
}

interface ComposeTab {
  id: string;
  label: string;
  icon?: string;
  /** 给了数字就显示（check 与任务页同口径：0 轮也显示 0）；附件只在有草稿附件时给 */
  num?: number;
}

/** 与任务页 dock 同序的 tab 集合：附件 / check / 反馈 / 插件区块。 */
function composeTabs(count: number, ctx: ComposeTaskCtx | null, plugins: GetTaskPluginEntry[]): ComposeTab[] {
  const tabs: ComposeTab[] = [{ id: 'attach', label: '附件', icon: 'list', num: count || undefined }];
  if (ctx?.canShowGoalLog) tabs.push({ id: 'check', label: 'check', icon: 'clock', num: ctx.goalLog.data?.count ?? 0 });
  if (ctx) tabs.push({ id: 'feedback', label: '反馈', icon: 'edit' });
  for (const e of plugins) {
    tabs.push({ id: e.segment, label: e.ui?.title || e.label, icon: e.icon || 'gear' });
  }
  return tabs;
}

interface ComposeDockPanelProps {
  dock: DockState;
  attachments: Attachment[];
  onRemove: (id: Attachment['id']) => void;
  onAddFile: () => void;
  /** 来源任务；评论页没带任务定位（极少见）时只有附件 tab。 */
  taskCtx?: ComposeTaskCtx | null;
  plugins?: GetTaskPluginEntry[];
  /** 插件区块声明的读取态：与任务页同一套「读取中 / 读取失败」文案 */
  pluginState?: { loading: boolean; error: string };
  /** 点 check tab（任务页同口径：切过去顺手重读一轮日志） */
  onOpenCheck?: () => void;
}

export function ComposeDockPanel({
  dock, attachments, onRemove, onAddFile, taskCtx = null, plugins = [], pluginState, onOpenCheck,
}: ComposeDockPanelProps) {
  const { dockOpen, dockH, dockRef, dockMax, showDockTab, onDockDragStart, toggleDockMax, setDockOpen } = dock;
  if (!dockOpen) return null;
  const count = attachments.length;
  const tabs = composeTabs(count, taskCtx, plugins);
  // 上次记下的 tab 可能这次不在集合里（换任务 / 插件被停用）→ 落回附件；
  // 但插件区块还在读取 / 读取失败时不能落回——否则「读取中 / 失败」永远看不到（任务页同口径）
  const pending = dock.dockTab.startsWith('plugin:') && !!(pluginState?.loading || pluginState?.error);
  const tab = tabs.some((t) => t.id === dock.dockTab) || pending ? dock.dockTab : 'attach';
  const pluginTab = tab.startsWith('plugin:') ? plugins.find((e) => e.segment === tab) : undefined;
  const openTab = (id: string) => {
    if (id === 'check' && onOpenCheck) onOpenCheck();
    else showDockTab(id);
  };
  return (
    <div className="mdw-dock" ref={dockRef} style={{ height: `${dockH}px` }}>
      <div
        className="mdw-dock-drag"
        role="separator"
        aria-orientation="horizontal"
        title="上下拖动调整信息面板高度（双击最大化 / 还原）"
        onMouseDown={onDockDragStart}
        onDoubleClick={toggleDockMax}
      />
      <div className="mdw-dock-head">
        <div className="mdw-dock-tabs" role="tablist" aria-label="信息面板">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`mdw-dock-tab${tab === t.id ? ' is-on' : ''}`}
              onClick={() => openTab(t.id)}
            >
              {t.icon && t.id.startsWith('plugin:') ? <Icon name={t.icon} title={undefined} /> : null}
              {t.label}
              {typeof t.num === 'number' ? <span className="mdw-dock-tab-num">{t.num}</span> : null}
            </button>
          ))}
        </div>
        <div className="mdw-dock-acts">
          {tab === 'attach' ? (
            <button
              type="button"
              className="mdw-dock-act"
              onClick={onAddFile}
              title="添加附件文件"
              aria-label="添加附件文件"
            >
              {/* icons.tsx 尚未类型化完（title 被推断为必填）：显式传 undefined 与不传等价 */}
              <Icon name="plus" title={undefined} />
            </button>
          ) : null}
          <button
            type="button"
            className="mdw-dock-act"
            onClick={toggleDockMax}
            title={dockMax ? '还原面板高度' : '最大化面板高度'}
            aria-label={dockMax ? '还原面板高度' : '最大化面板高度'}
          >
            <Icon name={dockMax ? 'collapse' : 'expand'} title={undefined} />
          </button>
          <button
            type="button"
            className="mdw-dock-act"
            onClick={() => setDockOpen(false)}
            title="关闭面板（底部状态栏仍保留入口）"
            aria-label="关闭面板"
          >
            <Icon name="x" title={undefined} />
          </button>
        </div>
      </div>
      <div className="mdw-dock-body">
        {tab === 'attach' ? (
          count ? (
            <AttachBar attachments={attachments} onRemove={onRemove} />
          ) : (
            <div className="mdw-dock-empty">
              还没有附件——把文件拖进本页任意位置、粘贴 / 拖图片进正文即附件，或点面板右上的＋添加文件。
            </div>
          )
        ) : null}

        {tab === 'check' && taskCtx?.canShowGoalLog ? <GoalLogBody goalLog={taskCtx.goalLog} /> : null}

        {tab === 'feedback' ? (
          <TaskReviewBody taskRow={taskCtx?.taskRow ?? null} ackHtml={taskCtx?.ackHtml || ''} actions={false} />
        ) : null}

        {tab.startsWith('plugin:') ? (
          pluginTab && taskCtx ? (
            <TaskPluginDockView
              entry={pluginTab}
              taskId={taskCtx.taskId}
              topicKey={taskCtx.topicKey}
              topic={taskCtx.topic}
              taskRow={taskCtx.taskRow}
              app={taskCtx.app}
            />
          ) : (
            <div className="mdw-dock-empty">
              {pluginState?.loading
                ? '读取插件区块…'
                : pluginState?.error
                  ? `插件区块读取失败：${pluginState.error}`
                  : '这个插件区块当前不可用（插件未启用或已卸载）。'}
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}

interface ComposeStatusBarProps {
  dock: DockState;
  count: number;
  taskCtx?: ComposeTaskCtx | null;
  plugins?: GetTaskPluginEntry[];
  /** 点 check 入口（任务页同口径：切过去顺手重读一轮日志） */
  onOpenCheck?: () => void;
}

export function ComposeStatusBar({ dock, count, taskCtx = null, plugins = [], onOpenCheck }: ComposeStatusBarProps) {
  const { dockOpen, showDockTab, setDockOpen } = dock;
  const tabs = composeTabs(count, taskCtx, plugins);
  const tab = tabs.some((t) => t.id === dock.dockTab) ? dock.dockTab : 'attach';
  const openTab = (id: string) => {
    if (id === 'check' && onOpenCheck) onOpenCheck();
    else showDockTab(id);
  };
  return (
    <div className="mdw-sbar">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`mdw-sbar-item${dockOpen && tab === t.id ? ' is-on' : ''}`}
          onClick={() => openTab(t.id)}
          title={t.id.startsWith('plugin:') ? t.label : undefined}
        >
          <Icon name={t.icon || 'list'} title={undefined} />
          <span className="mdw-sbar-lab">{t.label}</span>
          {typeof t.num === 'number' ? <span className="mdw-sbar-num">{t.num}</span> : null}
        </button>
      ))}
      <span className="mdw-sbar-grow" />
      {taskCtx?.taskRow ? (
        <span className="mdw-sbar-stat" title="被评论任务的状态">
          <StatusTag t={taskCtx.taskRow} title={undefined} />
        </span>
      ) : null}
      <span className="mdw-sbar-hint">Ctrl+S 提交</span>
      <button
        type="button"
        className={`mdw-sbar-chev${dockOpen ? ' is-open' : ''}`}
        onClick={() => setDockOpen((v) => !v)}
        title={dockOpen ? '收起信息面板' : '展开信息面板'}
        aria-expanded={dockOpen}
        aria-label={dockOpen ? '收起信息面板' : '展开信息面板'}
      >
        <Icon name="chevron" title={undefined} />
      </button>
    </div>
  );
}