// 评论 / 反馈编辑页的底部信息面板 + 状态栏（#382）。
//
// 外壳与任务页（page/dir/task-dock-panel.tsx + task-status-bar.tsx）、文档页
// （page/doc/doc-dock.tsx）同构：mdw-dock / mdw-sbar 类名 + useDock，只有面板内容
// 是本页自己的（附件条），存储命名空间用 'compose'，不跟任务页的 'task' 串台。
import { Icon } from '../../icons.jsx';
import AttachBar from '../attachments/attach-bar.jsx';
import type { Attachment } from '../attachments/attach-common.js';
import type { DockState } from '../../../page/dir/task-dock.js';

interface ComposeDockPanelProps {
  dock: DockState;
  attachments: Attachment[];
  onRemove: (id: Attachment['id']) => void;
  onAddFile: () => void;
}

export function ComposeDockPanel({ dock, attachments, onRemove, onAddFile }: ComposeDockPanelProps) {
  const { dockOpen, dockH, dockRef, dockMax, showDockTab, onDockDragStart, toggleDockMax, setDockOpen } = dock;
  if (!dockOpen) return null;
  const count = attachments.length;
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
          <button
            type="button"
            role="tab"
            aria-selected
            className="mdw-dock-tab is-on"
            onClick={() => showDockTab('attach')}
          >
            附件{count ? <span className="mdw-dock-tab-num">{count}</span> : null}
          </button>
        </div>
        <div className="mdw-dock-acts">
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
        {count ? (
          <AttachBar attachments={attachments} onRemove={onRemove} />
        ) : (
          <div className="mdw-dock-empty">
            还没有附件——粘贴 / 拖图片进正文即附件，或点面板右上的＋添加文件。
          </div>
        )}
      </div>
    </div>
  );
}

interface ComposeStatusBarProps {
  dock: DockState;
  count: number;
}

export function ComposeStatusBar({ dock, count }: ComposeStatusBarProps) {
  const { dockOpen, showDockTab, setDockOpen } = dock;
  return (
    <div className="mdw-sbar">
      <button
        type="button"
        className={`mdw-sbar-item${dockOpen ? ' is-on' : ''}`}
        onClick={() => showDockTab('attach')}
      >
        <Icon name="list" title={undefined} />
        <span className="mdw-sbar-lab">附件</span>
        {count ? <span className="mdw-sbar-num">{count}</span> : null}
      </button>
      <span className="mdw-sbar-grow" />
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