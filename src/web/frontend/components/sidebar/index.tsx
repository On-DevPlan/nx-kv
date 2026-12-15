// 侧边栏（应用壳的左栏）：品牌区（ns 切换 + 窗口控制钮）+ 搜索 + 树（全局池恒顶 → 看板 → 仓库）
// + 底部 sfoot（置顶条目 + 底栏「更多」行 + 右端设置入口，#353/#360）。
// #360：设置钮从品牌区挪到底栏「更多」行右端——顶部只管这块面板自身（空间 / 隐藏 / 收起），
// 底部管应用级入口。布局撤销/重做已整体下线（#96）：模型管理回退普通 state，不再保留入口。
// 收起成窄轨时保留设置入口（见 panel.jsx）。
// 拖拽编排 = 三段式落点（drag.js）；可见序 = 渲染序，键盘导航走同一份扁平序。
//
// **数据源**：仓库登记 + 看板（真实数据，见 model.js）。侧边栏不持有自己的分组体系，
// 也不持有自己的目录清单——「目录」就是仓库登记里的开发仓库。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Icon } from '../icons.jsx';
import { PopMenu, Modal } from '../popup/index.jsx';
import SearchRow from './search-row.js';
import BrandRow from './brand-row.js';
import { useToast } from '../toast/index.jsx';
import { useDialog } from '../popup/index.jsx';
import type { PopMenuItem } from '../popup/index.js';
import { api } from '../../api/client.js';
import RepoFormModal from '../../page/repos/repo-form-modal.jsx';
import { buildTree, fmtWaitLeft, fmtDeadlineClock, rKey, ACTIVE_KEY } from './model.js';
import type { SideRow, SideTree } from './model.js';
import { useSidebarDrag } from './use-sidebar-drag.js';
import { rowMenuItems, addMenuItems } from './row-menu.jsx';
import { useSidebarNs } from './use-sidebar-ns.js';
import NsHeadRow from './ns-row.js';
import NsDialogs from './ns-dialogs.js';
import TaskChildren from './task-children.jsx';
import { ensureQueueAndGo } from './queue-nav.js';
import SidebarFoot from './foot.jsx';
import { FootTabs } from './foot-tabs.jsx';
import { useFootItems } from './use-foot-items.js';
import type { AppRoute, BoardRow, LocalTopic, LocalTask, Prefs, RepoRow, ShellApi } from '../../types.js';
import type { TaskScope } from '../../api/tasks.js';

/**
 * 行图标：按**行语义**取资产名（全库见 svghub 资产库）。
 * 组=分支、开发仓库=盒子、参考仓库=带箭头的盒子，全局池=地球。
 */
function rowIcon(row: SideRow): string {
  if (row.type === 'board') return 'board';
  return row.repoType === 'ref' ? 'repo-ref' : 'repo';
}

/** 计数徽标文案：同一行同时有「跑 N」时补「等」字头——两个数字并排才不会被读混（#269） */
function pendingCount(n: number, alongsideRunning: boolean): string {
  return alongsideRunning ? `等 ${n}` : String(n);
}

/** Sidebar 入参（壳层唯一的数据入口）。 */
interface SidebarProps {
  /** 开发仓库（type != ref） */
  repos?: RepoRow[] | null;
  /** 看板 */
  boards?: BoardRow[] | null;
  /** 本机任务队列（按 cwd 匹配仓库） */
  topics?: LocalTopic[] | null;
  /** {view, key} */
  route?: Partial<AppRoute>;
  /** (hash) => void */
  onNavigate?: (hash: string) => void;
  /** 本机队列刷新（仓库无队列时「新建页」要先建队列再刷） */
  refreshLocal?: () => Promise<void>;
  /** UI 偏好（order / hidden / folded） */
  prefs?: Partial<Prefs>;
  /** (patch) => void（已持久化） */
  patchPrefs?: (patch: Partial<Prefs> | ((prev: Prefs) => Partial<Prefs>)) => void;
  /** 仓库/看板刷新（登记、归属变更后） */
  refreshRepos?: () => Promise<void>;
  /** 收起成窄轨（工作区面板：改 tabset weight） */
  onCollapse?: () => void;
  /** 一键完全隐藏（#323：展开态直达第三形态，不必先收起）——展开态宿主给 */
  onHide?: () => void;
  /** 一键展开（#323：隐藏态浮出面板直达展开态，不必先收起）——浮出面板给 */
  onExpand?: () => void;
  /** 全局动作：{resetLayout, openSettings} */
  shell?: ShellApi;
}

/** 菜单在场态：坐标 + 项；placement:'up' 时以 y 为锚点下缘向上生长（#353）。 */
export interface MenuState {
  x: number;
  y: number;
  items: PopMenuItem[];
  placement?: 'up' | 'down';
  /** 固定宽度（贴边控件按右缘反算 x 时一并给，避免内容伸出去） */
  width?: number;
}

export default function Sidebar({
  repos,
  boards,
  topics,
  route = {},
  onNavigate,
  refreshLocal,
  prefs = {},
  patchPrefs,
  refreshRepos,
  onCollapse,
  onHide,
  onExpand,
  shell,
}: SidebarProps) {
  const toast = useToast();
  const { dialog, node: dialogNode } = useDialog();
  const [kw, setKw] = useState('');
  const [menu, setMenu] = useState<MenuState | null>(null);      // {x,y,items}
  // #193：「＋」菜单的两个入口各自的表单弹窗（对齐 repos 页，替代单输入对话框）
  const [repoFormOpen, setRepoFormOpen] = useState(false);
  const [boardForm, setBoardForm] = useState<{ name: string; desc: string } | null>(null);
  const [kbIndex, setKbIndex] = useState(-1);  // 键盘焦点行
  // sfoot 条目清单（#351：常态即可拖拽排序，编辑态已下线）
  const footItems = useFootItems(prefs);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set()); // 展开子行的仓库 key
  // #269：运行中视图默认全展开（要看的是「谁在跑什么」），单行收起记在这里，不动常态的 expanded
  const [activeCollapsed, setActiveCollapsed] = useState<Set<string>>(() => new Set());
  // 搜索时模型会平铺（不按视图过滤），这里也就别套运行中的展开/裁剪口径
  const activeView = String(prefs.focusNs || '') === ACTIVE_KEY && !kw.trim();
  const treeRef = useRef<HTMLDivElement | null>(null);

  // 树模型：算崩了也**不能**让侧栏整块变空白（#194）——退回上一版成功的行，
  // 只在控制台留一条（不 toast：侧栏每秒都可能重算，刷屏比没提示更糟）。
  const lastTree = useRef<SideTree>({ rows: [], matchCount: 0 });
  const { rows, matchCount } = useMemo(() => {
    try {
      const t = buildTree(repos, boards, topics, prefs, kw);
      lastTree.current = t;
      return t;
    } catch (e) {
      console.error('[nx-kv] 侧栏树构建失败，沿用上一版行模型:', e);
      return lastTree.current;
    }
  }, [repos, boards, topics, prefs, kw]);
  // ─── 拖拽编排（#351：常态可拖，见 use-sidebar-drag.ts）───
  // 平铺排序以可见行的渲染序为底（order 常常是空的），所以 hook 得排在 rows 之后
  const visibleKeys = useMemo(() => rows.filter((r) => r.type !== 'ns').map(rKey), [rows]);
  const { dragRef, dropHint, onDragStart, onDragEnd, onDragOver, onDragLeave, onDrop, onTreeDropTail } =
    useSidebarDrag({ prefs, patchPrefs, visibleKeys });
  // #167：折叠分区的条目行在渲染层跳过（model 输出是扁平序，折叠由这里收口——
  // 条目归属分区用「最近的 ns 头」判定，避免引入第二份数据）
  const hiddenByNs = useMemo(() => {
    const hiddenKeys = new Set<string>();
    let cur: string | null = null;
    let curCollapsed = false;
    for (const r of rows) {
      if (r.type === 'ns') {
        cur = r.key;
        curCollapsed = !!r.collapsed;
        continue;
      }
      if (cur && curCollapsed) hiddenKeys.add(r.type === 'board' ? 'board:' + String(r.id) : r.key);
    }
    return hiddenKeys;
  }, [rows]);

  // #303：组行任务来自多个成员队列，按**对象身份**反查 topics（跨队列同号很多，按 id 会删错）；
  // 定位不到时 task-children 退回仓库 cwd。
  const taskScopeOf = useCallback((task: LocalTask): TaskScope | null => {
    const hit = (topics || []).find((tp) => (tp.tasks || []).some((x) => x === task));
    return hit ? { key: hit.key } : null;
  }, [topics]);

  // ─── 等待倒计时（#182）───
  // 第二个时间源：只要有一行在等就每秒推进一次，一行都没等就把定时器停掉（空闲时不跑无意义的 setState）。
  const [nowMs, setNowMs] = useState(() => Date.now());
  const anyWaiting = useMemo(() => rows.some((r) => r.waiting && r.waitingDeadlineMs), [rows]);
  useEffect(() => {
    if (!anyWaiting) return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [anyWaiting]);

  /**
   * 等待标记 = 圆点 + 倒计时（「剩 4:32」）。hover 给完整口径：谁在等 + 剩多久 +
   * 截止钟点（倒计时看趋势，钟点看绝对时间）。放在 `.nm` **外面**——行名是 ellipsis
   * 容器，塞进去窄栏会被截掉。
   */
  const waitTag = (row: SideRow, tip: string) => {
    if (!row.waiting) return null;
    const left = fmtWaitLeft(row.waitingDeadlineMs, nowMs);
    const clock = fmtDeadlineClock(row.waitingDeadlineMs);
    return (
      <span className="wtimer" title={clock ? `${tip} · 剩至 ${clock}` : tip}>
        <span className="wdot" aria-hidden />
        {left ? <span className="wleft">{left}</span> : null}
      </span>
    );
  };

  const isActive = (row: SideRow) => {
    if (row.type === 'repo') return route.view === 'dir' && route.key === row.topicKey;
    if (row.type === 'board') return route.view === 'group' && route.key === row.id;
    return false;
  };

  // 当前路由所在仓库 / 组自动展开子行（深链 / 总览跳转进来也能看到层级）
  useEffect(() => {
    const key = route.key;
    if (!key) return;
    const id = route.view === 'dir' ? key : route.view === 'group' ? 'board:' + key : '';
    if (!id) return;
    setExpanded((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, [route.view, route.key]);

  const toggleExpanded = useCallback((key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  /** 行当前是否展开：运行中视图默认全展开，只认「被单行收起」的集合（常态 expanded 原样保留） */
  const isRowOpen = (key: string) => (activeView ? !activeCollapsed.has(key) : expanded.has(key));
  const toggleRowOpen = useCallback(
    (key: string) => {
      if (!activeView) {
        toggleExpanded(key);
        return;
      }
      setActiveCollapsed((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    },
    [activeView, toggleExpanded]
  );

  // #178：分区装配（操作 + 成员选择弹窗 + 候选）全部收在 use-sidebar-ns（纯显示态）
  const nsOps = useSidebarNs({ patchPrefs, toast, dialog, setMenu, repos, boards, namespaces: prefs.namespaces });
  const { nsForm, setNsForm, addFor, setAddFor, candidatesFor, manageOpen, setManageOpen, observeOpen, setObserveOpen, labelOf, setFocusNs, reorderNs, removeNs, renameNs, newNsAndMove, addToNs, removeItemFromNs, dropToCurrent, openNsMenu, toggleNsCollapse, moveToNs, removeFromNs } = nsOps;

  // 点击：看板 = 进组视图（成员仍在组面板里下拉选择，树里不铺成员仓库；
  // 但 chevron 可展开**本组任务**子行，与仓库行的任务子行同构）；
  // 仓库 = 进目录（子任务表）；全局 = 进全局池。
  // 仓库行没有任务队列时（topicKey 为空）点行 = 先建队列再进（与「新建页」同一套）。
  const openRow = useCallback(
    (row: SideRow) => {
      if (row.type === 'board') {
        onNavigate?.('#/group/' + encodeURIComponent(String(row.id)));
      } else if (row.topicKey) {
        onNavigate?.('#/dir/' + encodeURIComponent(row.topicKey));
      } else {
        ensureQueueAndGo({ row, onNavigate, refreshLocal, toast });
      }
    },
    [onNavigate, refreshLocal, toast]
  );

  // chevron：展开/收起（仓库 = 项目任务；组 = 本组任务）
  const toggleRow = useCallback(
    (row: SideRow) => {
      // #251：仓库行 / 组行都可展开（按 topicKey / board id 记）
      toggleRowOpen(
        row.type === 'board' ? 'board:' + String(row.id || row.key) : (row.topicKey || row.key)
      );
    },
    [onNavigate, toggleRowOpen]
  );

  // ─── 键盘导航：↑↓ 在可见行间移动（序 = 渲染序），Enter 打开，Esc 退出 ───
  const onTreeKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (menu) return; // 菜单开着时按键归菜单
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setKbIndex((i) => {
        if (i < 0) return e.key === 'ArrowDown' ? 0 : rows.length - 1;
        return Math.min(rows.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
      });
    } else if (e.key === 'Home') {
      e.preventDefault();
      setKbIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setKbIndex(rows.length - 1);
    } else if (e.key === 'Enter') {
      const row = rows[kbIndex];
      if (kbIndex >= 0 && row) openRow(row);
    } else if (e.key === 'Escape') {
      setKbIndex(-1);
    }
  };

  // ─── 行菜单（菜单内容见 row-menu.jsx）───
  const openRowMenu = (e: ReactMouseEvent<HTMLElement>, row: SideRow) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: rowMenuItems({
        row, prefs, patchPrefs, onNavigate, boards,
        onDataChanged: refreshRepos, refreshLocal, toast, dialog,
        namespaces: prefs.namespaces, onMoveToNs: moveToNs, onRemoveFromNs: removeFromNs,
        onNewNsFor: (r) => setNsForm({ id: '', name: '', moveTo: r.type === 'board' ? 'board:' + String(r.id) : String(r.key || '') }),
      }),
    });
  };

  // ─── 登记仓库 / 新建看板（#193：对齐 repos 页——仓库走同款表单弹窗，看板带初始描述）───
  const addMenu = (e: ReactMouseEvent<HTMLButtonElement>) => {
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: addMenuItems({
        onAddRepo: () => setRepoFormOpen(true),
        onNewBoard: () => setBoardForm({ name: '', desc: '' }),
        onNewNs: () => setNsForm({ id: '', name: '' }),
      }),
    });
  };

  const saveBoard = async () => {
    if (!boardForm || !boardForm.name.trim()) return;
    try {
      await api('/api/boards', { method: 'POST', body: { name: boardForm.name.trim(), desc: boardForm.desc.trim() } });
      toast('已新建看板 ' + boardForm.name.trim());
      setBoardForm(null);
      await refreshRepos?.();
    } catch (err) {
      toast('新建失败: ' + (err as Error).message);
    }
  };

  // 一份清单都没读到（#194：这两份清单是侧栏树的全部原料，空 = 树只剩提示）
  const noData = !(repos || []).length && !(boards || []).length;

  return (
    <aside id="side">
      <div className="shead">
        <BrandRow
          namespaces={prefs.namespaces}
          focusNs={String((prefs as any).focusNs || '')}
          onFocusNs={setFocusNs}
          onNewNs={() => setNsForm({ id: '', name: '' })}
          onManage={() => setManageOpen(true)}
          onAddCurrent={() => {
            const list = prefs.namespaces || [];
            const cur = String((prefs as any).focusNs || '') || list[0]?.id || '';
            if (cur) setAddFor(cur);
          }}
          onDropHere={(key) => { dropToCurrent(key, String((prefs as any).focusNs || '')); toast('已加入当前命名空间'); }}
          onCollapse={onCollapse}
          onHide={onHide}
          onExpand={onExpand}
        />
        <SearchRow
          kw={kw}
          onKw={setKw}
          matchCount={matchCount}
          onAddMenu={addMenu}
          onMore={() => setObserveOpen(true)}
        />
        {/* #314：sfoot 上移的条目落成选项卡（选中显示 icon+名称，其余只显示 icon） */}
        <FootTabs route={route} onNavigate={onNavigate} prefs={prefs} patchPrefs={patchPrefs}
          items={footItems} setMenu={setMenu} />
      </div>

      <div
        id="tree"
        ref={treeRef}
        tabIndex={0}
        onKeyDown={onTreeKey}
        onDragOver={(e) => { if (dragRef.current?.type === 'repo') e.preventDefault(); }}
        onDrop={onTreeDropTail}
      >
        {rows.map((row, i) => {
          // #167：折叠分区内的条目行直接不出（计数在 ns 头上仍可见）
          const rowKey = row.type === 'board' ? 'board:' + String(row.id) : row.key;
          if ((row.type === 'repo' || row.type === 'board') && hiddenByNs.has(rowKey)) return null;
          // 组行也可展开（与仓库行同构）：expanded 里用 `board:<id>` 前缀，不与 topicKey 混
          const boardOpen = row.type === 'board' && isRowOpen('board:' + String(row.id || row.key));
          return (
          row.type === 'ns' ? (
            <NsHeadRow
              row={row}
              kbFocus={kbIndex === i}
              dropHint={dropHint}
              onOpen={() => toggleNsCollapse(row.key)}
              onToggle={() => toggleNsCollapse(row.key)}
              onAdd={() => setAddFor(row.key)}
              onMenu={(e) => openNsMenu(e, row)}
              onDragStart={(e) => onDragStart(e, row)}
              onDragEnd={onDragEnd}
              onDragOver={(e) => onDragOver(e, row)}
              onDragLeave={onDragLeave}
              onDrop={(e) => onDrop(e, row)}
            />
          ) : row.type === 'board' ? (
            <div className="tblock" key={(row as any).nsId ? `${(row as any).nsId}:b:${row.id}` : 'b:' + row.id}>
              <button
                className={'trow group' + (isActive(row) ? ' active' : '') + (boardOpen ? ' open' : '') + (kbIndex === i ? ' kb-focus' : '')}
                onClick={() => openRow(row)}
                onContextMenu={(e) => openRowMenu(e, row)}
                draggable
                onDragStart={(e) => onDragStart(e, row)}
                onDragEnd={onDragEnd}
                onDragOver={(e) => onDragOver(e, row)}
                onDragLeave={onDragLeave}
                onDrop={(e) => onDrop(e, row)}
                data-drop={dropHint?.id === row.id ? dropHint?.zone : undefined}
                title={`${row.name} · ${row.count} 个目录${row.desc ? `\n${row.desc}` : ''}`}
              >
                <span
                  className="tw" role="button" tabIndex={-1} aria-label="展开本组任务"
                  onClick={(e) => { e.stopPropagation(); toggleRow(row); }}
                >
                  <Icon name="chevron" size={10} />
                </span>
                <span className="gico"><Icon name="board" /></span>
                <span className="nm">{row.name}</span>
                {waitTag(row, '组内有 agent 等待回填')}
                {row.claimed > 0 && (
                  <span className="cnt doing" title={`本组正在跑 ${row.claimed} 条`}>跑 {row.claimed}</span>
                )}
                {/* 尾徽标：运行中视图只报待领取（为 0 就不显示成员数，免得被读成待领取）；
                    其它视图维持原口径「有待领取报待领取，否则报成员数」 */}
                {row.pending > 0 ? (
                  <span className="cnt" title={`待领取 ${row.pending} · 成员 ${row.count} 个`}>
                    {pendingCount(row.pending, row.claimed > 0)}
                  </span>
                ) : !activeView ? (
                  <span className="cnt" title={`待领取 ${row.pending} · 成员 ${row.count} 个`}>{row.count}</span>
                ) : null}
                <span className="more" role="button" tabIndex={-1} aria-label="看板菜单"
                  onClick={(e) => openRowMenu(e, row)}>
                  <Icon name="dots" size={13} />
                </span>
              </button>
              {boardOpen && (
                <TaskChildren row={row} route={route} onNavigate={onNavigate} refreshLocal={refreshLocal} taskScopeOf={taskScopeOf} activeOnly={activeView} />
              )}
            </div>
          ) : (
            <div key={(row as any).nsId ? `${(row as any).nsId}:${row.type}:${row.key}` : row.type + ':' + row.key} className="tblock">
              <button
                className={
                  'trow' + (row.type === 'repo' && row.groupId ? ' child' : '') +
                  (row.type === 'repo' && isRowOpen(row.topicKey || row.key) ? ' open' : '') +
                  (isActive(row) ? ' active' : '') +
                  (row.pending > 0 ? ' pinned' : '') +
                  (kbIndex === i ? ' kb-focus' : '')
                }
                onClick={() => openRow(row)}
                onContextMenu={(e) => openRowMenu(e, row)}
                title={row.cwd ? `${row.name}\n${row.cwd}\n${row.desc || row.summary || ''}` : row.name}
                draggable
                onDragStart={(e) => onDragStart(e, row)}
                onDragEnd={onDragEnd}
                onDragOver={(e) => onDragOver(e, row)}
                onDragLeave={onDragLeave}
                onDrop={(e) => onDrop(e, row)}
                data-drop={dropHint?.id === row.key ? dropHint?.zone : undefined}
              >
                <span
                  className="tw" role="button" tabIndex={-1} aria-label="展开子任务"
                  onClick={(e) => { e.stopPropagation(); toggleRow(row); }}
                >
                  <Icon name="chevron" size={10} />
                </span>
                <span className="gico">
                  {row.icon ? <span className="trow-icon" aria-hidden>{row.icon}</span> : <Icon name={rowIcon(row)} />}
                </span>
                <span className="nm">
                  {row.name}
                </span>
                {row.claimed > 0 && (
                  <span className="cnt doing" title={`正在跑 ${row.claimed} 条`}>跑 {row.claimed}</span>
                )}
                {row.pending > 0 && (
                  <span className="cnt" title={`待领取 ${row.pending}`}>{pendingCount(row.pending, row.claimed > 0)}</span>
                )}
                {waitTag(row, 'agent 等待回填中')}
                <span
                  className="more" role="button" tabIndex={-1} aria-label="行菜单"
                  onClick={(e) => openRowMenu(e, row)}
                >
                  <Icon name="dots" size={13} />
                </span>
              </button>
              {/* 展开键与 openRow 同源（topicKey，空则退仓库 key）——否则无队列仓库永远展不开 */}
              {isRowOpen(row.topicKey || row.key) && (
                <TaskChildren row={row} route={route} onNavigate={onNavigate} refreshLocal={refreshLocal} taskScopeOf={taskScopeOf} activeOnly={activeView} />
              )}
            </div>
          )
          );
        })}
        {!rows.length && (
          <div className="tree-empty">
            {kw
              ? '没有匹配的仓库'
              : noData ? (
                // 行模型为空时的**唯一**线索（#194）：给一个可点的重试——仓库/看板两份清单任一失败都还能自愈。
                <button className="trow" title="重新读取仓库与看板清单" onClick={() => refreshRepos?.()}>
                  <span className="gico"><Icon name="repo" /></span>
                  <span className="nm">清单没读到 · 点这里重试</span>
                </button>
              ) : (
                // #174：有数据但一行都出不来 = 当前视图（分区 / 运行中）里没有条目，给出路
                // #269：运行中空着是有意义的信息（全都跑完了），别让人以为是没数据
                activeView ? '没有正在跑或待领取的任务' : '当前视图没有条目'
              )}
          </div>
        )}
        <div className="droptail" aria-hidden="true" />
      </div>

      {/* sfoot = 置顶条目 + 底栏「更多」行（右端设置入口 #360）；namespace 切换在头部品牌行 */}
      <SidebarFoot route={route} onNavigate={onNavigate} prefs={prefs} patchPrefs={patchPrefs}
        items={footItems} setMenu={setMenu} onSettings={() => shell?.openSettings()} />

      {menu && <PopMenu x={menu.x} y={menu.y} items={menu.items} placement={menu.placement} width={menu.width} onClose={() => setMenu(null)} />}
      {/* #193：登记仓库 = repos 页同款表单（路径探测 / key 归一 / 名称与描述齐备） */}
      {repoFormOpen ? (
        <RepoFormModal
          editing={null}
          repos={(repos || []) as unknown as Parameters<typeof RepoFormModal>[0]['repos']}
          onClose={() => setRepoFormOpen(false)}
          onSaved={() => refreshRepos?.()}
        />
      ) : null}
      {/* #193：新建看板 = 分组管理同款字段（名称 + 初始描述） */}
      {boardForm ? (
        <Modal title="新建看板（项目组）" onClose={() => setBoardForm(null)}>
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="sb-board-name">名称</label>
              <input
                id="sb-board-name"
                value={boardForm.name}
                spellCheck="false"
                placeholder="看板名，如 前端 / nx 家族"
                onChange={(e) => setBoardForm((f) => (f ? { ...f, name: e.target.value } : f))}
              />
            </div>
            <div className="form-field">
              <label htmlFor="sb-board-desc">初始描述</label>
              <textarea
                id="sb-board-desc"
                rows={3}
                spellCheck="false"
                value={boardForm.desc}
                onChange={(e) => setBoardForm((f) => (f ? { ...f, desc: e.target.value } : f))}
              />
            </div>
            <div className="form-acts">
              <button type="button" className="btn ghost" onClick={() => setBoardForm(null)}>取消</button>
              <button type="button" className="btn" disabled={!boardForm.name.trim()} onClick={saveBoard}>新建看板</button>
            </div>
          </div>
        </Modal>
      ) : null}
      <NsDialogs
        form={nsForm}
        onFormClose={() => setNsForm(null)}
        onSave={(id, name, moveKey) => {
          if (id === '@@edit') { if (nsForm && name.trim()) setNsForm({ ...nsForm, name }); return; }
          if (id) renameNs(id, name); else newNsAndMove(name, moveKey);
        }}
        addFor={addFor}
        addNsName={(prefs.namespaces || []).find((n) => n.id === addFor)?.name || ''}
        addCandidates={addFor ? candidatesFor(addFor) : []}
        onAddClose={() => setAddFor(null)}
        onAdd={(keys) => { if (addFor) addToNs(addFor, keys); toast(`已添加 ${keys.length} 项到命名空间`); }}
        manageOpen={manageOpen}
        namespaces={prefs.namespaces || []}
        focusNs={String((prefs as any).focusNs || '')}
        onManageClose={() => setManageOpen(false)}
        onEditNsName={(id, name) => { setManageOpen(false); setNsForm({ id, name }); }}
        onReorderNs={(from, to) => reorderNs(from, to)}
        onRemoveNs={(id) => removeNs(id)}
        onNewNs={() => setNsForm({ id: '', name: '' })}
        onFocusNs={(id) => setFocusNs(id)}
        onAddToNs={(id) => { setManageOpen(false); setAddFor(id); }}
        onRemoveNsItem={(nsId, key) => { removeItemFromNs(nsId, key); toast('已从分区移除'); }}
        observeOpen={observeOpen}
        onObserveClose={() => setObserveOpen(false)}
        labelOf={labelOf}
      />
      {dialogNode}
    </aside>
  );
}
