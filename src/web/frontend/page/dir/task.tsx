// MD 页签面板 —— 一个 MD 页 = 工作区里的一等页签。
//
// 开哪几页、在哪开、能不能并排都由工作区布局管（可拖拽 / 可拆分 / 可浮出）；
// 这个面板只管**一页的内容**：编辑、保存/提交、附件、撤销重做、划选浮条。
//
// 文档内容存在会话内存（doc-store.js），页签身份在 FlexLayout 模型里——
// 两者分工明确：布局归布局，内容归内容。
import VscCrumbs from '../../components/layout/vsc-crumbs.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { Model } from 'flexlayout-react';
import { getTaskAttachments, getTaskBlocks, previewTask } from './api.js';
import { useToast } from '../../components/toast/index.jsx';
import { useDialog } from '../../components/popup/index.jsx';
import ToolBar from '../../components/md/shell/tool-bar.jsx';
import PmEditorHost from '../../components/md/pm/pm-editor-host.jsx';
import SelMenu from '../../components/md/menus/sel-menu.jsx';
import { openComposer } from '../../components/md/composer/composer-launch.js';
import ShortcutSheet from '../../components/md/shell/shortcut-sheet.jsx';
import { useApp } from '../../app-context.jsx';
import type { Attachment } from '../../components/md/attachments/attach-common.js';
import type { AttachAreaHandle } from '../../components/md/attachments/attach-area.jsx';
import { pushHistory, redoHistory, undoHistory } from '../../modules/md/md-history.js';
import { onAnchorJump } from '../../modules/md/doc-bus.js';
import { resolveAnchor } from '../../../../shared/blocks/index.js';
import type { BlockIndexRow } from '../../../../shared/blocks/index.js';
import {
  liveBodyBlocks,
  titleFromMd,
  stripTitleHeading,
} from '../../modules/md/md-parse.js';
import { usePretaskEntries } from '../../modules/pretask/use-pretask.js';
import { defaultEntryOf } from '../../modules/pretask/default-entry.js';
import {
  docIdOf,
  getDoc,
  saveDoc,
  scopeOf,
  useDocs,
} from '../../modules/md/doc-store.js';
import type { LocalTask, LocalTopic } from '../../types.js';
import { useDock } from './task-dock.js';
import { openPanel } from '../../workspace.js';
import { useGoal } from './task-goal.js';
import { useChain } from './task-chain.js';
import { useSelMenu } from './task-sel-menu.js';
import { useTaskActions } from './task-actions.js';
import { useUndoDelete } from '../../components/task-panel/undo-delete.js';
import { useFeedback } from './task-feedback.js';
import { pretaskScopeOf, useDerivedCtx } from './task-derived-ctx.js';
import { useBesideOps } from './task-beside.js';
import { PreviewModal } from './task-preview-modal.jsx';
import { DockPanel } from './task-dock-panel.jsx';
import { StatusBar } from './task-status-bar.jsx';
import { goalSection } from './task-goal-section.jsx';
import { HistoryView } from './task-history-view.jsx';
import { BoardSection } from './task-board-section.jsx';
import { NotFoundView } from './task-not-found.jsx';
import { BesideHeader } from './task-beside-header.jsx';
import { findGroupTask, renderMarkdownHtml } from './task-utils.js';
import type { DocState, EditorApi, GroupResolved, HistorySnapshot, PreviewState } from './task-utils.js';

interface PagePanelProps {
  dirKey?: string;
  groupId?: string;
  /** 任务号（路由 ?task=N）。**声明为必填是外部边界契约**：面板 config 来自外部，
     缺省时由 panels.tsx 的 `any` 流进来（与旧 JS 完全一致），内部按「查不到这条任务」处理。 */
  task: string;
  beside?: boolean;
  tabId?: string;
  model?: Model | null;
  historyId?: number | null;
}

export default function PagePanel({ dirKey, groupId, task, beside = false, tabId, model, historyId = null }: PagePanelProps) {
  const app = useApp();
  const toast = useToast();
  const { dialog, node: dialogNode } = useDialog();
  const rows = app.rows || [];
  const refreshLocal = app.refreshLocal;

  // 组锚定页（#86）：dirKey 缺席、groupId 在场——路由是 #/group/<boardId>?task=N，
  // 这条任务物理上落在哪个成员队列，在这里搜出来（优先 boardMark 指向本组的候选）。
  // 队列数据（rows 轮询）到位前解析为空，随后自然补上。
  const groupAnchored = !!(groupId && !dirKey);
  const groupResolved = useMemo<GroupResolved | null>(
    () => (groupAnchored ? findGroupTask(rows, (app.repoData && app.repoData.boards) || [], groupId, task) : null),
    [groupAnchored, rows, app.repoData, groupId, task]
  );
  // 本页所属队列的 key：组锚定 = 解析出的成员队列；目录锚定 = dirKey
  const topicKey = (groupResolved && groupResolved.topic && groupResolved.topic.key) || dirKey || '';

  // 文档作用域：任务正文的会话缓存按队列 scope 存，任务换号由 promoteDoc 迁移。
  const scope: string = scopeOf(topicKey);
  const id = docIdOf(scope, task);

  // 本目录的主题（提交/删除要它的 cwd）
  const topic = useMemo<LocalTopic | null>(() => {
    if (groupAnchored) return (groupResolved && groupResolved.topic) || null;
    return rows.find((r) => r.key === topicKey) || null;
  }, [rows, topicKey, groupAnchored, groupResolved]);

  // 本页的 pretask 上下文与默认入口：目录/组两种语义，「新任务」与「＋ 新建页」同口径。
  const pretaskScope = useMemo(
    () => pretaskScopeOf({
      topicKey,
      dirKey: String(dirKey || ''),
      groupAnchored,
      groupId: String(groupId || ''),
      topic,
      boards: (app.repoData && app.repoData.boards) || [],
    }),
    [topicKey, dirKey, groupAnchored, groupId, topic, app.repoData],
  );
  const entryCtx = pretaskScope.ctx;
  const entryState = usePretaskEntries({
    topic: topicKey,
    repo: pretaskScope.repoKey,
    group: pretaskScope.groupKey,
  });
  // 「＋ 新建页」的默认入口（#286 口径 + #300）：只有本主题**显式配置**才启动入口，
  // 未配置 = 空白任务页；不允许回落链（否则编辑页新建会跑起插件第一个 action）。
  const defaultEntry = defaultEntryOf(entryState);

  const taskRow = useMemo<LocalTask | null>(
    () => (topic?.tasks || []).find((x) => String(x.id) === String(task)) || null,
    [topic, task]
  );

  // doc-store 的快照形状尚未类型化（useDocs 被推断成 {}）：按契约收口为 docId → 文档
  const docs = useDocs() as Record<string, DocState | undefined>;
  const doc = docs[id] || null;
  // #47：老草稿里存过的 preview 一律按实时预览处理，只有 edit 是源码态
  const editorMode = doc && doc.mode === 'edit' ? 'edit' : 'split';

  // ─── 钩子状态 ───
  const dock = useDock();
  const { dockOpen, setDockOpen, dockTab, dockH, dockRef, dockMax, showDockTab, onDockDragStart, toggleDockMax } = dock;

  const goalState = useGoal({ id, topicKey, task, taskRow });
  const { goalDraft, setGoalDraft, goal, goalEditable, goalPromptEditable, declaredGoal, goalLog, loadGoalLog, canShowGoalLog } = goalState;

  const chainState = useChain({
    task, taskRow, topicKey, topic, groupAnchored, groupId,
    app, historyId,
  });
  const { historyNode, isChainTip, latestChild, openLatestRound } = chainState;

  const selMenuState = useSelMenu({ id });
  const { selMenu, setSelMenu, lastSel, placeSelMenu, onEditorTextSel, closeSelMenu } = selMenuState;

  // ─── 本地状态 ───
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [fixedDraft, setFixedDraft] = useState(false);
  const fileMdRef = useRef<HTMLInputElement | null>(null);
  const fileAttRef = useRef<HTMLInputElement | null>(null);
  const attachAreaRef = useRef<AttachAreaHandle | null>(null);
  const articleRef = useRef<HTMLDivElement | null>(null);
  // 正文块索引（PM 内核挂载用）：持久块 ID 回到编辑器 → 评论锚能精确命中
  const [blocks, setBlocks] = useState<BlockIndexRow[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (task == null) {
      setBlocks([]);
      return undefined;
    }
    const q = `key=${encodeURIComponent(topicKey || '')}&id=${Number(task)}`;
    getTaskBlocks(q)
      .then((d) => {
        if (!cancelled) setBlocks(Array.isArray(d?.blocks) ? d.blocks : []);
      })
      .catch(() => {
        if (!cancelled) setBlocks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [task, topicKey]);
  const reviewBarRef = useRef<HTMLDivElement | null>(null);
  const editorApiRef = useRef<EditorApi | null>(null);
  const histRef = useRef<Map<string, HistorySnapshot>>(new Map());

  // #168：ref 引用在正文里显示**文档标题**（用户在文档里填的标题）——
  // 需要服务端附件清单里的 ref 条目（标题是服务端读盘补的）。
  const [refAtts, setRefAtts] = useState<Attachment[]>([]);
  useEffect(() => {
    let alive = true;
    const t = taskRow;
    if (!t || !t.id) return undefined;
    const q = new URLSearchParams({ id: String(t.id) });
    if (topicKey) q.set('key', topicKey);
    else if (t.cwd) q.set('cwd', t.cwd);
    getTaskAttachments(q.toString())
      .then((d) => { if (alive) setRefAtts((d && (d.attachments || d.data?.attachments)) || []); })
      .catch(() => { if (alive) setRefAtts([]); });
    return () => { alive = false; };
  }, [taskRow, topicKey]);

  // 阅读视图：剥掉首个一级标题行——它就是文档标题（页头已渲染），正文再渲染一遍是重复
  const previewHtml: string = useMemo(
    () => (doc ? renderMarkdownHtml(stripTitleHeading(doc.body), refAtts.length ? refAtts : doc.attachments) : ''),
    [doc, refAtts]
  );
  // 评论锚定位（P3）：链面板点评论的「定位」→ 解析锚 → 滚到那块并闪一下。
  // 锚解析三级降级（命中 / 引文重锚 / 漂移）——漂移时给提示，不假装能定位。
  useEffect(
    () =>
      onAnchorJump(async (detail) => {
        const a = detail.anchor;
        if (!a) return;
        try {
          // 寻址用 key（队列 key）而不是 cwd：cwd 可能为空（组队列 / 面板态），
          // 空 cwd 会解析到别的队列 → 404 → 定位静默失败（2026-12-02 实测）。
          const q = `key=${encodeURIComponent(topicKey || '')}&id=${Number(task)}`;
          const blk = await getTaskBlocks(q);
          if (a.target?.id && blk.taskId && String(a.target.id) !== String(blk.taskId)) {
            toast('这条评论锚在另一条任务上');
            return;
          }
          const texts = liveBodyBlocks(doc?.body || '');
          const hit = resolveAnchor(a, blk.blocks, texts);
          if (hit.seq == null) {
            toast('锚点已漂移：引文在正文里找不到对应段落');
            return;
          }
          // 落点：PM 的块（data-block-id）→ live preview 的块（data-i）
          const el =
            articleRef.current?.querySelector(`[data-block-id="${hit.blockId}"]`) ||
            articleRef.current?.querySelector(`.mdw-lp-block[data-i="${hit.seq}"]`) ||
            null;
          if (!el) {
            toast('找不到锚定段落');
            return;
          }
          el.scrollIntoView({ block: 'center', behavior: 'smooth' });
          // 闪烁：PM 走**装饰**（手工加 class 会被 updateState 冲掉），旧编辑器走 DOM class
          const api = editorApiRef.current;
          if (api?.flashBlock) api.flashBlock(String(hit.blockId));
          else {
            el.classList.add('is-anchor-hit');
            window.setTimeout(() => el.classList.remove('is-anchor-hit'), 1800);
          }
        } catch (e) {
          toast(String((e as Error).message || e));
        }
      }),
    [doc?.body, task, topicKey, toast],
  );

  // 验收条 ack：agent 完成总结常带 md（加粗/列表/标题）——按正文同一套渲染，不要当纯文本。
  const ackHtml = useMemo(
    () => (taskRow?.roundSummary ? renderMarkdownHtml(taskRow.roundSummary) : ''),
    [taskRow?.roundSummary]
  );

  const guard = useCallback((fn: () => Promise<unknown>) => fn().catch((e) => toast(String((e as Error).message || e))), [toast]);
  const markDirty = useCallback(() => setDirty(true), []);

  // 固定草稿态以服务端任务行为准；保存时用本地状态（rows 刷新前的点击也立即生效）。
  useEffect(() => {
    setFixedDraft(!!taskRow?.fixedDraft);
  }, [id, taskRow?.fixedDraft]);

  const { docFm, parentRef, boardCtx } = useDerivedCtx({ doc, beside, topicKey, topic, task, app });

  // 首开这一页时把内容「种」进去：真实任务用服务端正文与归属。
  useEffect(() => {
    if (docs[id]) return;
    if (taskRow) {
      getDoc(id, {
        title: titleFromMd(taskRow.text),
        body: taskRow.text,
        ...(taskRow.boardKey ? { boardKey: String(taskRow.boardKey) } : {}),
        ...(taskRow.repoKey ? { projectKey: String(taskRow.repoKey) } : {}),
      });
    }
  }, [id, taskRow]);

  // ─── 动作钩子 ───
  // #208：任务页删除去二次确认，软删成功弹 5 秒撤销窗（全局 Provider）
  const undoDel = useUndoDelete();
  const actions = useTaskActions({
    doc, id, task, taskRow, topicKey, topic, boardCtx, docFm,
    groupAnchored, groupId, app, model: model || null, tabId, defaultEntry, entryCtx, refreshLocal,
    markDirty, histRef, editorApiRef, attachAreaRef,
    setDirty, fixedDraft, setFixedDraft,
    goal, goalEditable, goalPromptEditable, declaredGoal, guard, dialog, showDockTab,
    undoDelete: (item) => undoDel?.(item),
  });
  const { submit, importMd, delTask, canComplete, canCancel, closeTask, canFixedDraft, toggleFixedDraft, addFiles, newTask, cloneCur, forkCur, openProgress, openAttachPanel } = actions;

  const feedback = useFeedback({
    doc, task, taskRow, topicKey, topic, dirKey,
    groupAnchored, groupId, app, model: model || null, tabId, refreshLocal,
    closeSelMenu, lastSel, selMenu, dirty, setDirty, guard,
  });
  const { openFeedback, submitCommentInPlace, openCommentFromToolbar } = feedback;

  // ─── 时间目标 UI（#78）───
  const openGoalLog = useCallback(() => {
    showDockTab('check');
    loadGoalLog();
  }, [showDockTab, loadGoalLog]);

  const { goalBadge, goalMenu } = goalSection({
    goal, goalDraft, setGoalDraft, goalEditable, goalPromptEditable, declaredGoal, openGoalLog, markDirty, task,
  });

  // ─── 预览提示词（任务 #65）───
  const openPreview = useCallback(() => {
    setPreview({ busy: true });
    const body = { cwd: topic?.cwd, key: topicKey, id: Number(task) };
    previewTask(body)
      .then((d) => setPreview({ data: d }))
      .catch((e) => setPreview({ error: String((e as Error).message || e) }));
  }, [topic?.cwd, topicKey, task]);

  // ─── 标题与正文双向同步 ───
  const onTitle = (next: string, kind = 'typing') => {
    if (!doc) return;
    pushHistory(histRef.current, id, { title: doc.title, body: doc.body }, kind);
    markDirty();
    const patch: Partial<DocState> = { title: next };
    if (editorMode !== 'split' && /^# (?!#)/m.test(doc.body)) {
      patch.body = doc.body.replace(/^# (?!#).+$/m, `# ${next || '未命名任务'}`);
    }
    saveDoc(id, patch);
  };

  const onBody = (next: string, kind = 'op') => {
    if (!doc) return;
    pushHistory(histRef.current, id, { title: doc.title, body: doc.body }, kind);
    markDirty();
    const patch: Partial<DocState> = { body: next };
    if (editorMode !== 'split') patch.title = titleFromMd(next);
    saveDoc(id, patch);
  };

  const undo = () => {
    if (!doc) return;
    const snap = undoHistory(histRef.current, id, { title: doc.title, body: doc.body });
    if (!snap) return;
    saveDoc(id, { title: snap.title, body: snap.body });
    markDirty();
    requestAnimationFrame(() => editorApiRef.current?.caretFromDiff?.(doc.body, snap.body));
  };

  const redo = () => {
    if (!doc) return;
    const snap = redoHistory(histRef.current, id, { title: doc.title, body: doc.body });
    if (!snap) return;
    saveDoc(id, { title: snap.title, body: snap.body });
    markDirty();
    requestAnimationFrame(() => editorApiRef.current?.caretFromDiff?.(doc.body, snap.body));
  };

  // ─── 划选浮条（#124 跨块选区）───
  // ⚠️ 测试断言依赖 task.jsx 内出现 blockRange / liveBodyBlocks(doc.body) / deleteBlockRange 字样，
  // 故 onPreviewMouseUp 与 SelMenu 的 onCopy/onDelete 保持在本文件内联。
  const onPreviewMouseUp = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!doc || editorMode === 'edit') return;
    // DOM 事件目标是外部边界：按 Element 取 closest
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('#mdw-sel-menu')) return;
    if (target?.closest('textarea')) return;
    const sel = window.getSelection();
    const text = String(sel || '').trim();
    if (!text || text.length < 1) {
      setSelMenu(null);
      return;
    }
    // 有选中文本时 sel 必不为 null（上面的 text 判空已经兜住）
    if (!sel) return;
    if (!articleRef.current?.contains(sel.anchorNode)) {
      setSelMenu(null);
      return;
    }
    // 跨块选区（#124）：两端落在不同视图块 → 记下触到的块区间，浮层多给
    // 「删除选区」（块粒度整段移除）与「复制」（整段 Markdown 源码）。
    const elOf = (n: Node | null): Element | null => (n?.nodeType === 3 ? n.parentElement : (n as Element | null));
    const bA = elOf(sel.anchorNode)?.closest?.('.mdw-lp-block');
    const bF = elOf(sel.focusNode)?.closest?.('.mdw-lp-block');
    let blockRange: [number, number] | null = null;
    if (bA && bF && bA !== bF && articleRef.current?.contains(bF)) {
      const na = Number(bA.getAttribute('data-i'));
      const nf = Number(bF.getAttribute('data-i'));
      if (Number.isInteger(na) && Number.isInteger(nf) && na !== nf) {
        blockRange = [Math.min(na, nf), Math.max(na, nf)];
      }
    }
    // 锚定**选区末行**（松手处）：按整段选区的包围盒居中会让浮层落在离手很远的地方
    // （#92「划线跨行不丝滑」）
    const range = sel.getRangeAt(0);
    const rects = range.getClientRects();
    const last = rects[rects.length - 1] ?? range.getBoundingClientRect();
    placeSelMenu('task', text, last.right - 60, last.bottom + 8, blockRange ? { blockRange } : {});
  };

  // 旁路三件套（打开来源原文 / 关闭自己 / 下拉任务预览原文）抽到 task-beside.ts（行数门禁）
  const { openParentBeside, closeBesideSelf, openTaskBeside } = useBesideOps({
    parentRef, model: model ?? null, appModel: app.model ?? null, toast, topicKey, tabId,
  });

  const pickAtt = (accept: string) => {
    if (fileAttRef.current) fileAttRef.current.accept = accept;
    fileAttRef.current?.click();
  };

  // Ctrl/⌘ ⇧ O：评论任务并排打开原文（#37）——编辑态也放行，不与常见编辑快捷键冲突
  useEffect(() => {
    if (!parentRef || beside) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey) return;
      if (String(e.key || '').toLowerCase() !== 'o') return;
      e.preventDefault();
      openParentBeside();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [parentRef, beside, openParentBeside]);

  // 链节点旁路：只读展示 history 快照（不占编辑文档）
  if (historyId != null) {
    return <HistoryView historyId={historyId} historyNode={historyNode} closeBesideSelf={closeBesideSelf} />;
  }

  // 读不到文档分两种：**还在读**（队列首轮没回来）与**确实没有这一条**（被删 / 深链写错）。
  if (!doc) {
    if (app.localReady === false) {
      return <div className="mdw"><div className="pad muted">载入中…</div></div>;
    }
    return <NotFoundView task={task} app={app} groupAnchored={groupAnchored} groupId={groupId} dirKey={dirKey} />;
  }

  return (
    <div className={`mdw${beside ? ' is-beside' : ''}`} data-mode={editorMode} onMouseUp={onPreviewMouseUp}>
      {dialogNode}
      {preview && <PreviewModal state={preview} onClose={() => setPreview(null)} />}
      {beside && <BesideHeader onClose={closeBesideSelf} />}
      <div className="mdw-main">
        <div className="mdw-top">
          {/* #254：顶条换 VS Code 式面包屑（命名空间 > 组/目录 > 任务；点段弹同级、
              悬浮出复制钮）。不再显示标题行——原 mdw-path 的两个信号
              （未保存 / 目录已不存在）下沉到这一行保留。 */}
          <VscCrumbs onPreviewTask={openTaskBeside} />
          {String(taskRow?.status || '') === 'plan' ? (
            <span className="mdw-top-state is-draft">当前为草稿</span>
          ) : null}
          {dirty ? <span className="mdw-top-state is-dirty">当前未保存</span> : null}
          {topic?.cwdExists === false && (
            <span
              className="mdw-top-note"
              title="工作目录已不存在：目录被删除或磁盘未挂载。任务本身还在，只是不再有对应目录。"
            >
              · 目录已不存在
            </span>
          )}
        </div>

        <BoardSection
          boardCtx={boardCtx}
          docFm={docFm}
          projectEditable={!taskRow || taskRow.status === 'pending' || taskRow.status === 'plan'}
          doc={doc}
          id={id}
          markDirty={markDirty}
        />

        <ToolBar
          mode={editorMode}
          onMode={(m: string) => saveDoc(id, { mode: m })}
          showMark={editorMode !== 'edit'}
          submitLabel={
            String(taskRow?.status || '') === 'plan'
              ? fixedDraft
                ? '保存（草稿）'
                : '保存并发布'
              : '保存并同步'
          }
          onNew={newTask}
          onSubmit={submit}
          onChain={() => {
            const m = model || app.model;
            if (!m) return;
            openPanel(m, {
              component: 'chain',
              name: `任务链 #${task}`,
              // 与主区 page 面板同形：目录页给 dirKey（已解析的队列 key），组锚定页给 groupId
              config: groupAnchored ? { groupId, task: String(task) } : { dirKey: topicKey, task: String(task) },
            });
          }}
          onPreview={openPreview}
          onImg={() => pickAtt('image/*')}
          onAtt={openAttachPanel}
          onImport={() => fileMdRef.current?.click()}
          onClone={cloneCur}
          onFork={forkCur}
          onComplete={canComplete ? () => closeTask('done') : null}
          onPlan={canFixedDraft ? toggleFixedDraft : null}
          planLabel={fixedDraft ? '固定草稿态：开（保存后留草稿）' : '固定草稿态：关（保存后转待领取）'}
          onCancelTask={canCancel ? () => closeTask('cancel') : null}
          onMark={openCommentFromToolbar}
          onDraft={null}
          onDelete={delTask}
          onOverview={() => app.onNavigate && app.onNavigate('#/overview')}
          onProg={openProgress}
          onSource={parentRef ? openParentBeside : null}
          onShortcuts={() => setShowShortcuts(true)}
          goalBadge={goalBadge}
          goalMenu={goalMenu}
        />

        {/* 正文编辑器：**PM 内核是默认**（?kernel=legacy 回退旧双态） */}
        <PmEditorHost
          ref={articleRef}
          writable
          savedIndex={blocks}
          mode={editorMode}
          title={doc.title}
          body={doc.body}
          previewHtml={previewHtml}
          onTitle={onTitle}
          onBody={onBody}
          attachments={refAtts.length ? [...doc.attachments, ...refAtts] : doc.attachments}
          docKey={id}
          editorApiRef={editorApiRef}
          onFiles={addFiles}
          onTextSel={onEditorTextSel}
          onSave={submit}
          onUndo={undo}
          onRedo={redo}
          onCloseSelMenu={closeSelMenu}
          attachHost={{
            host: 'task',
            hostId: Number(task),
            hostCwd: topic?.cwd,
            allow: { file: true, url: true, folder: true, task: true, ref: true, repo: true },
            taskOptions: (topic?.tasks || []).map((t: LocalTask) => ({ id: t.id, text: t.text, status: t.status })),
          }}
        />

        <DockPanel
          dockOpen={dockOpen} dockTab={dockTab} dockH={dockH} dockRef={dockRef} dockMax={dockMax}
          showDockTab={showDockTab} onDockDragStart={onDockDragStart} toggleDockMax={toggleDockMax} setDockOpen={setDockOpen}
          canShowGoalLog={canShowGoalLog} goalLog={goalLog} openGoalLog={openGoalLog}
          task={task} topic={topic} topicKey={topicKey} model={model || null} app={app}
          refreshLocal={refreshLocal}
          attachAreaRef={attachAreaRef} reviewBarRef={reviewBarRef}
          taskRow={taskRow} ackHtml={ackHtml}
          isChainTip={isChainTip} latestChild={latestChild} openFeedback={openFeedback} openLatestRound={openLatestRound}
        />

        <StatusBar
          dockOpen={dockOpen} dockTab={dockTab} showDockTab={showDockTab} setDockOpen={setDockOpen}
          canShowGoalLog={canShowGoalLog} goalLog={goalLog} openGoalLog={openGoalLog}
          taskRow={taskRow} task={String(task || '')} topicKey={topicKey}
        />
      </div>


      <SelMenu
        at={selMenu}
        onFormat={(op: string) => {
          editorApiRef.current?.format?.(op);
          closeSelMenu();
        }}
        onCompose={() => {
          const m = model || app.model;
          if (!m) return;
          const quote = String(selMenu?.text || lastSel.current || '');
          openComposer(m, {
            mode: 'comment',
            quote,
            taskLabel: task != null ? '#' + task : '',
            taskTitle: String(doc?.title || '').replace(/^#+\s*/, ''),
            src: { dirKey: topicKey || dirKey || '', task: String(task), name: `原文 #${task}` },
            onSubmit: (payload: { text?: string; attachments?: Attachment[]; inserts?: string }) => submitCommentInPlace({ ...payload, quote }),
          });
          closeSelMenu();
        }}
        onCopy={() => {
          // 跨块选区（#124）：复制整段块的 Markdown 源码（粘回任务不丢格式）；
          // 单块选区维持原行为（复制渲染后的文字）。
          const br = selMenu?.blockRange;
          let payload = '';
          if (br && doc) {
            const blocks: string[] = liveBodyBlocks(doc.body);
            if (br[1] < blocks.length) {
              payload = blocks
                .slice(br[0], br[1] + 1)
                .filter((b: string) => String(b ?? '').trim())
                .join('\n\n');
            }
          }
          navigator.clipboard?.writeText(payload || lastSel.current || selMenu?.text || '');
          toast('已复制');
          closeSelMenu();
        }}
        onDelete={
          selMenu?.blockRange
            ? () => {
                const br = selMenu.blockRange;
                if (!br) return;
                const ok = editorApiRef.current?.deleteBlockRange?.(br[0], br[1]);
                if (ok) toast(`已删除 ${br[1] - br[0] + 1} 个块（Ctrl+Z 可撤销）`);
                else toast('选区已失效');
                closeSelMenu();
              }
            : undefined
        }
      />

      <input
        ref={fileAttRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          // ⚠️ 先拷贝再清 value：FileList 是活引用，`value = ''` 会把它清空
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length) addFiles(files);
        }}
      />
      <input
        ref={fileMdRef}
        type="file"
        accept=".md,text/markdown,text/plain"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) importMd(f);
        }}
      />
      {showShortcuts && <ShortcutSheet onClose={() => setShowShortcuts(false)} />}
    </div>
  );
}
