// 当前仓库下展开的 MD 页面子行（对齐原型：仓库挂 md）。
// 仓库点击 = 展开/收起这组子行；点具体子行才进工作台全屏编辑。
// 末尾恒置「＋ 新建页」：空仓库展开也有落点，新页以新页签打开。
//
// 任务来自**任务队列**（topic）：一个仓库路径下可能有多个队列主题，未删除任务汇总成一组子行。
// 仓库还没有队列时只剩「＋ 新建页」一个子行——点它先建队列再进工作台（queue-nav.js）。
//
// 显示序：**未完成（待领取）优先**（sortTasksForDisplay）；长度：#181 起默认铺 8 条，
// 尾部「…还有 N 条」**点一次只多加载 10 条**，另有「收起」还原到 8 条。
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../icons.jsx';
import { PopMenu } from '../popup/index.jsx';
import type { PopMenuItem } from '../popup/index.js';
import { useToast } from '../toast/index.jsx';
import { removeTaskItem, restoreTaskItem } from '../../api/tasks.js';
import type { TaskScope } from '../../api/tasks.js';
import { useUndoDelete } from '../task-panel/undo-delete.js';
import { notifyDeleted } from '../task-panel/delete-feedback.js';
import { taskLabel } from './model.js';
import type { SideRow } from './model.js';
import { ensureQueueKey } from './queue-nav.js';
import { startDefaultEntry } from '../../modules/pretask/open-entry.js';
import { createTaskAndOpen } from '../../modules/task/create.js';
import { useApp } from '../../app-context.jsx';
import { readGroupProject } from '../../page/group/group-project-memo.js';
import { statusTone, statusShort } from '../status-tag/model.js';
import { sortTasksForDisplay, inFlightTasks, isGroupTask } from '../../modules/board/board-view.js';
import TaskHoverCard, { useTaskHoverPreview } from '../layout/task-hover-card.jsx';
import { taskPreviewOf } from '../layout/task-preview.js';
import type { AppRoute, LocalTask } from '../../types.js';

// 任务行的单字状态徽标（侧栏太窄，只放一个字）：等=待领取 / 跑=进行中 / 完=已完成 / 档=收口。
// 文案与配色的映射走 components/status-tag/model.js（#121 全应用唯一口径：
// 等=浅灰、跑=蓝 --doing、完=绿 --live；t.from 只是来源标记，不参与状态判断）。

// 兄弟模块类型桥：board-view 尚未类型化（`tasks = []` 默认值把形参推成 never[]），
// 这里按实际契约声明一次——它毕业成强类型后此桥退化为恒等。
const sortTasksForDisplayBridge = sortTasksForDisplay as unknown as (tasks: LocalTask[]) => LocalTask[];
const inFlightTasksBridge = inFlightTasks as unknown as (tasks: LocalTask[]) => LocalTask[];

/** 侧栏默认铺开的任务子行条数。 */
const SIDE_TASK_LIMIT = 8;
/** #188：点「…还有 N 条」时每次多加载几条。 */
const SIDE_TASK_STEP = 10;

/** TaskChildren 入参。 */
export interface TaskChildrenProps {
  row: SideRow;
  /** 当前路由（#227）：用来标出「中间页正在编辑哪条任务」。 */
  route?: Partial<AppRoute>;
  onNavigate?: (hash: string) => void;
  refreshLocal?: () => Promise<void>;
  /**
   * 任务 → 所属队列（侧栏按 topics 现取）。组行的任务来自多个成员队列，
   * 不能拿组行自己的 key 当 scope；定位不到就退回仓库行的 cwd。
   */
  taskScopeOf?: (task: LocalTask) => TaskScope | null;
  /** #269：运行中视图——只铺在飞任务（已领取在前、待领取其次），不铺历史与新建立口 */
  activeOnly?: boolean;
}

export default function TaskChildren({ row, route, onNavigate, refreshLocal, taskScopeOf, activeOnly = false }: TaskChildrenProps) {
  const app = useApp();
  const toast = useToast();
  const undoDel = useUndoDelete();
  const [taskMenu, setTaskMenu] = useState<{ x: number; y: number; task: LocalTask } | null>(null);
  // 仓库行：多个 topic 的 tasks 汇总；组行：model 已按「本组任务」口径（frontmatter.board）算好，直接铺（#85：组任务归组页管）
  const tasks = useMemo(() => {
    const list: LocalTask[] = row.type === 'board'
      ? (row.tasks || [])
      : (row.topics || []).flatMap((t) => (t.tasks || []).filter((x) => !x.deletedAt && !isGroupTask(x)));
    return activeOnly ? inFlightTasksBridge(list) : sortTasksForDisplayBridge(list);
  }, [row, activeOnly]);
  // 导航基址：组 = 组页（#/group/<id>，任务详情带 ?task=）；仓库 = 工作台，
  // 用 **topicKey**（工作台按它找队列），不是仓库 key
  const isBoard = row.type === 'board';
  const base = isBoard
    ? `#/group/${encodeURIComponent(String(row.id || row.key))}`
    : `#/dir/${encodeURIComponent(row.topicKey || row.key)}`;
  const [limit, setLimit] = useState(SIDE_TASK_LIMIT);
  // #298：任务子行复用预览卡。卡片内容按「任务号」从当前 tasks 现取——仓库数据刷新
  // 重建数组后不会指到旧对象。
  const hp = useTaskHoverPreview();
  const hk = hp.hover;
  const hoverTask = hk ? tasks.find((x) => 'task:' + String(x.id) === hk.key) || null : null;
  const hoverPreview = hoverTask ? taskPreviewOf(hoverTask) : null;
  const shown = tasks.slice(0, limit);
  const rest = tasks.length - shown.length;

  // ── #227：两件事 ──────────────────────────────────────────────
  // ① 当前中间页打开的是哪条任务：一屏几十条任务，不标出来根本看不出在编辑哪条。
  //    路由里的 key 与上面的 base 用同一个来源，key 才对得上。
  const routeTask = String(route?.task || '');
  const currentTaskId =
    routeTask &&
    (isBoard
      ? route?.view === 'group' && route?.key === String(row.id || '')
      : route?.view === 'dir' && route?.key === String(row.topicKey || row.key))
      ? routeTask
      : '';
  // ② 点一下要立刻有反馈：点击先乐观点亮（pendingId），路由跟上后由 currentTaskId 接管。
  //    1.5s 内路由没跟上就撤掉——点了没反应不能一直亮着骗人。
  const [pendingId, setPendingId] = useState('');
  const pendingTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (pendingTimer.current) window.clearTimeout(pendingTimer.current);
    },
    [],
  );
  const openTask = (id: string) => {
    setPendingId(id);
    if (pendingTimer.current) window.clearTimeout(pendingTimer.current);
    pendingTimer.current = window.setTimeout(() => {
      setPendingId((cur) => (cur === id ? '' : cur));
    }, 1500);
    onNavigate?.(`${base}?task=${encodeURIComponent(id)}`);
  };

  // ── 任务子行右键（#303）：与任务页行尾菜单同一删除口径——软删 + 5 秒撤回 + 刷新 ──
  const scopeOf = (t: LocalTask): TaskScope | null =>
    taskScopeOf?.(t) || (row.type === 'repo' && row.cwd ? { cwd: row.cwd } : null);
  const deleteTask = async (t: LocalTask) => {
    const scope = scopeOf(t);
    if (!scope) {
      toast('定位不到这条任务的队列，未删除');
      return;
    }
    const label = taskLabel(t);
    try {
      await removeTaskItem({ ...scope, id: Number(t.id) });
      notifyDeleted(
        undoDel,
        {
          title: label,
          restore: async () => {
            await restoreTaskItem({ ...scope, id: Number(t.id) });
            toast(`已撤回「${label}」`);
            await refreshLocal?.();
          },
        },
        () => toast(`已删除「${label}」`),
      );
      await refreshLocal?.();
    } catch (err) {
      toast('删除失败: ' + (err as Error).message);
    }
  };
  const taskMenuItems: PopMenuItem[] = taskMenu
    ? [
        { label: '打开任务', icon: 'folder', onClick: () => openTask(String(taskMenu.task.id)) },
        'sep',
        {
          label: '删除此任务（可撤回 / 回收站可找回）',
          icon: 'trash',
          danger: true,
          onClick: () => void deleteTask(taskMenu.task),
        },
      ]
    : [];

  // 待点击的那条优先：切过去的过程中不能两条同时亮着。
  const activeId = pendingId || currentTaskId;
  // 侧栏「新建页」与目录页主按钮同口径：走本 topic 配置的默认入口（面板入口也会直接打开）；
  // 没有可用入口时就地落一条 plan 草稿（真实实体），再打开编辑页。
  const openNewPage = async () => {
    try {
      const topicKey = await ensureQueueKey({ row, refreshLocal, toast });
      if (!topicKey) return;
      const handled = await startDefaultEntry({
        topicKey,
        repoKey: row.key,
        cwd: row.cwd,
        name: row.name,
        navigate: onNavigate || (() => {}),
        refreshLocal,
      });
      if (!handled) {
        // 组行没有可用入口：回组页由它按成员仓库创建（组任务必须有归属项目）。
        if (isBoard) {
          onNavigate?.(base);
          return;
        }
        await createTaskAndOpen(
          { onNavigate, refreshLocal },
          { text: '', title: '', status: 'plan', dirKey: topicKey, cwd: row.cwd || '' },
        );
      }
    } catch {
      const topicKey = row.topicKey;
      if (isBoard) {
        onNavigate?.(base);
        return;
      }
      if (!topicKey) return;
      await createTaskAndOpen(
        { onNavigate, refreshLocal },
        { text: '', title: '', status: 'plan', dirKey: topicKey, cwd: row.cwd || '' },
      ).catch(() => {});
    }
  };

  // 组行「新建任务」直接落库：跳组页在当前组是同 hash no-op（点不动），且语义本就该建任务。
  // 归属项目沿用组页 sel 口径（readGroupProject 记忆优先，否则第一个成员）。
  const createGroupTask = async () => {
    const boardId = String(row.id || row.key || '');
    const members = (row.members || []).filter(Boolean);
    if (!boardId || !members.length) {
      toast('这个组还没有成员——先到组里「添加成员」，再建任务');
      return;
    }
    const remembered = readGroupProject(boardId);
    const project = members.includes(remembered) ? remembered : members[0]!;
    try {
      await createTaskAndOpen(
        { openPage: app.openPage, onNavigate, refreshLocal },
        { text: '', title: '', status: 'plan', groupId: boardId, board: boardId, project },
      );
    } catch (err) {
      toast('新建任务失败: ' + ((err as Error).message || err));
    }
  };
  return (
    <>
      {shown.map((t) => {
        const isCurrent = activeId === String(t.id);
        return (
          <button
            key={`${row.topicKey || row.key}:t:${t.id}`}
            type="button"
            className={'trow child task-child' + (isCurrent ? ' is-current' : '') + (activeOnly && t.status === 'pending' ? ' is-pending' : '')}
            aria-current={isCurrent ? 'true' : undefined}
            title={isCurrent ? '中间页正在编辑这条任务' : undefined}
            onMouseEnter={(e) => hp.open('task:' + String(t.id), e.currentTarget)}
            onMouseLeave={hp.end}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              hp.close(); // 右键要开菜单，别让预览卡压在菜单上
              setTaskMenu({ x: e.clientX, y: e.clientY, task: t });
            }}
            onClick={(e) => {
              e.stopPropagation();
              openTask(String(t.id));
            }}
          >
            {/* #106：子行按类型只有 task 一种，统一 list 图标没有信息量；
                换成任务编号（序列号）能一眼看出队列规模与位置。 */}
            <span className="gico num" aria-hidden="true">#{t.id}</span>
            <span className="nm">{taskLabel(t)}</span>
            <span className={`cnt ${statusTone(t)}`}>
              {statusShort(t)}
            </span>
          </button>
        );
      })}
      {/* 「…还有 N 条」：点一次只多加载 10 条（#188），不一次铺开全部 */}
      {rest > 0 && (
        <button
          type="button"
          className="trow child task-more"
          onClick={(e) => {
            e.stopPropagation();
            setLimit((n) => n + SIDE_TASK_STEP);
          }}
        >
          <span className="gico"><Icon name="dots" size={12} /></span>
          <span className="nm">…还有 {rest} 条</span>
        </button>
      )}
      {limit > SIDE_TASK_LIMIT && (
        <button
          type="button"
          className="trow child task-more"
          title="收起，只留前几条"
          onClick={(e) => {
            e.stopPropagation();
            setLimit(SIDE_TASK_LIMIT);
          }}
        >
          <span className="gico"><Icon name="chevron" size={12} /></span>
          <span className="nm">收起</span>
        </button>
      )}
      {/* 运行中视图是「看全局」的读态：不给每个主题再挂一条新建入口（把版面留给在飞任务） */}
      {!activeOnly && (isBoard ? (
        // 直接落一条带本组语义的 plan 任务并打开编辑页；归属项目在编辑页工具区仍可改。
        <button
          type="button"
          className="trow child task-new"
          onClick={(e) => {
            e.stopPropagation();
            void createGroupTask();
          }}
        >
          <span className="gico"><Icon name="plus" size={12} /></span>
          <span className="nm">新建任务</span>
        </button>
      ) : (
        <button
          type="button"
          className="trow child task-new"
          title="按目录默认入口新建"
          onClick={(e) => {
            e.stopPropagation();
            void openNewPage();
          }}
        >
          <span className="gico"><Icon name="plus" size={12} /></span>
          <span className="nm">新建页</span>
        </button>
      ))}
      {taskMenu ? (
        <PopMenu
          x={taskMenu.x}
          y={taskMenu.y}
          items={taskMenuItems}
          onClose={() => setTaskMenu(null)}
        />
      ) : null}
      {hk && hoverPreview && hoverTask ? (
        <TaskHoverCard
          anchor={hk.rect}
          preview={hoverPreview}
          dirName={row.name}
          cardRef={hp.cardRef}
          onEnter={hp.keep}
          onLeave={hp.close}
          onOpen={() => {
            hp.close();
            openTask(String(hoverTask.id));
          }}
        />
      ) : null}
    </>
  );
}
