// MD 页签面板 —— 一个 MD 页 = 工作区里的一等页签。
//
// 开哪几页、在哪开、能不能并排都由工作区布局管（可拖拽 / 可拆分 / 可浮出）；
// 这个面板只管**一页的内容**：编辑、保存/提交、附件、撤销重做、划选浮条。
//
// 文档内容存在会话内存（doc-store.js），页签身份在 FlexLayout 模型里——
// 两者分工明确：布局归布局，内容归内容。
import VscCrumbs from '../../components/layout/vsc-crumbs.jsx';
import StatusTag from '../../components/status-tag/index.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Model } from 'flexlayout-react';
import { getTaskAttachments, previewTask } from './api.js';
import { useToast } from '../../components/toast/index.jsx';
import { useDialog } from '../../components/popup/index.jsx';
import ToolBar from '../../components/md/shell/tool-bar.jsx';
import PmEditorHost from '../../components/md/pm/pm-editor-host.jsx';
import SelMenu from '../../components/md/menus/sel-menu.jsx';
import { openComposer } from '../../components/md/composer/composer-launch.js';
import ShortcutSheet from '../../components/md/shell/shortcut-sheet.jsx';
import { activeBinding, isKeyCapture, matchesBinding } from '../../modules/keymap.js';
import { useApp } from '../../app-context.jsx';
import type { Attachment } from '../../components/md/attachments/attach-common.js';
import type { AttachAreaHandle } from '../../components/md/attachments/attach-area.jsx';
import { pushHistory } from '../../modules/md/md-history.js';
import { titleFromMd } from '../../modules/md/md-parse.js';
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
import { openPanel, openBesideMain } from '../../workspace.js';
import { useGoal } from './task-goal.js';
import { useChain } from './task-chain.js';
import { useAnchorJump, useAnchorMarks, useBodyBlocks, openQuotePanel } from './task-anchor.js';
import { useSelMenu } from './task-sel-menu.js';
import { useTaskActions } from './task-actions.js';
import { useUndoDelete } from '../../components/task-panel/undo-delete.js';
import { useSaveScope } from '../../modules/use-save-scope.js';
import { useTaskDetail } from '../../modules/task/use-task-detail.js';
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
import { parseMentionHref } from '../../modules/md/attach-mention.js';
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
  // 插件动作的调用上下文：与 pretask 同源，另带当前任务号（插件据此定位这条任务）。
  const pluginCtx = useMemo(
    () => ({
      ...entryCtx,
      location: { ...(entryCtx.location || {}), taskId: String(task || '') },
    }),
    [entryCtx, task]
  );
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
  // 列表 lite 不带回填正文：本页按需单独取这一条（ack 条 / 反馈引用 / dock 用全文）
  const detail = useTaskDetail(topicKey, taskRow ? task : null);
  const taskView = useMemo<LocalTask | null>(
    () => (taskRow && detail && Number(detail.id) === Number(taskRow.id)
      ? { ...taskRow, roundSummary: String(detail.roundSummary ?? taskRow.roundSummary ?? '') }
      : taskRow),
    [taskRow, detail]
  );

  // doc-store 的快照形状尚未类型化（useDocs 被推断成 {}）：按契约收口为 docId → 文档
  const docs = useDocs() as Record<string, DocState | undefined>;
  const doc = docs[id] || null;

  // ─── 钩子状态 ───
  const dock = useDock();
  const { dockOpen, setDockOpen, dockTab, dockH, dockRef, dockMax, showDockTab, onDockDragStart, toggleDockMax } = dock;

  const goalState = useGoal({ id, topicKey, task, taskRow });
  const { goalDraft, setGoalDraft, goal, goalEditable, goalPromptEditable, declaredGoal, goalLog, loadGoalLog, canShowGoalLog } = goalState;

  const chainState = useChain({
    task, taskRow, topicKey, topic, groupAnchored, groupId,
    app, historyId,
  });
  const { historyNode, isChainTip, latestChild, openLatestRound, chainApi, chainSettled } = chainState;

  const selMenuState = useSelMenu({ id });
  const { selMenu, lastSel, onEditorTextSel, closeSelMenu } = selMenuState;

  // ─── 本地状态 ───
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [, setDirty] = useState(false);
  const [fixedDraft, setFixedDraft] = useState(false);
  const fileMdRef = useRef<HTMLInputElement | null>(null);
  const fileAttRef = useRef<HTMLInputElement | null>(null);
  const attachAreaRef = useRef<AttachAreaHandle | null>(null);
  const articleRef = useRef<HTMLDivElement | null>(null);
  // 正文块索引（PM 内核挂载用：持久块 ID 回到编辑器 → 评论锚能精确命中）
  const blocks = useBodyBlocks({ task, topicKey });
  // 原文里被评论的文字（反向标记）；链与块索引复用 useChain / useBodyBlocks 已拉的——同一条反馈链只拉一次（#413）。
  const anchorMarks = useAnchorMarks({ task, topicKey, body: doc?.body ?? '', chain: chainApi, blocks, chainSettled });
  // 评论标记：块级由 PM 装饰接管；这里只挂视图态的历史兜底
  useEffect(() => {
    const root = articleRef.current;
    if (!root) return undefined;
    root.querySelectorAll('.mdw-lp-block.is-anchored-block').forEach((el) => {
      el.classList.remove('is-anchored-block');
      el.removeAttribute('data-cid');
    });
    if (!anchorMarks.length) return undefined;
    for (const m of anchorMarks) {
      const el = root.querySelector(`.mdw-lp-block[data-i="${m.seq}"]`);
      if (!el) continue;
      el.classList.add('is-anchored-block');
      el.setAttribute('data-cid', String(m.cid));
    }
    return undefined;
  }, [anchorMarks, doc?.body]);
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

  // 评论锚「定位」跳转（链面板 → 主区）；rowId 用来滤掉「锚在别的任务上」的请求
  // （taskRow.id 是主题内 seq，锚的 target 存的是全局行 id）
  useAnchorJump({ task, rowId: taskRow?.rowId, topicKey, body: doc?.body, blocks, editorApiRef, articleRef, toast });

  // 验收条 ack：agent 完成总结常带 md（加粗/列表/标题）——按正文同一套渲染，不要当纯文本。
  const ackHtml = useMemo(
    () => (taskView?.roundSummary ? renderMarkdownHtml(taskView.roundSummary) : ''),
    [taskView?.roundSummary]
  );

  const guard = useCallback((fn: () => Promise<unknown>) => fn().catch((e) => toast(String((e as Error).message || e))), [toast]);
  const markDirty = useCallback(() => setDirty(true), []);

  // 固定草稿态以服务端任务行为准；保存时用本地状态（rows 刷新前的点击也立即生效）。
  useEffect(() => {
    setFixedDraft(!!taskRow?.fixedDraft);
  }, [id, taskRow?.fixedDraft]);

  // 换任务只换 id/doc，dirty 是挂载态不会自清——跟着 id 归零，避免旧任务的编辑态带到新任务
  useEffect(() => {
    setDirty(false);
  }, [id]);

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
  // Ctrl/⌘+S 落到这一页就「保存并同步」（等价工具栏保存），不再交给浏览器存网页
  const panelRef = useSaveScope(submit);

  const feedback = useFeedback({
    doc, task, taskRow: taskView, topicKey, topic, dirKey,
    groupAnchored, groupId, app, model: model || null, tabId, refreshLocal,
    closeSelMenu, lastSel, selMenu, setDirty, guard, editorApiRef,
  });
  const { openFeedback, submitCommentInPlace, openCommentFromToolbar, captureAnchor } = feedback;

  // 点评论正文里的「> 锚定：」引用块 → 右侧并排显示那段原文
  const openQuoteBeside = useCallback(
    () => openQuotePanel(model || app.model, chainApi?.tree, app.rows, topicKey, toast),
    [model, app.model, chainApi, app.rows, topicKey, toast],
  );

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

  // 正文里的 @ 引用：ref → 开文档页签；task 按全局行 id 在快照里反查所在队列再开任务页。
  const openMention = useCallback((href: string) => {
    const target = parseMentionHref(href);
    if (!target) return;
    const m = model || app.model;
    if (target.kind === 'repo') {
      const hit = rows.find((t: any) => String(t.repo?.key || '') === target.id);
      return app.onNavigate?.(hit?.key ? `#/dir/${encodeURIComponent(hit.key)}` : '#/repos');
    }
    if (target.kind === 'ref') {
      if (!m) return;
      const att = (doc?.attachments || []).find(
        (a: any) => a.kind === 'ref' && String(a.refId || a.targetKey || '').replace(/^ref:/, '') === target.id
      );
      openPanel(m, {
        component: 'doc',
        name: String(att?.title || att?.name || '文档'),
        config: { docId: 'ref:' + target.id },
        location: 'center',
      });
      return;
    }
    for (const t of rows) {
      const hit = (t.tasks || []).find((x: any) => Number(x.rowId) === target.id);
      if (!hit) continue;
      if (app.openPage) app.openPage({ dirKey: t.key, task: String(hit.id), name: `#${hit.id}` });
      else app.onNavigate?.(`#/dir/${encodeURIComponent(t.key)}?task=${encodeURIComponent(String(hit.id))}`);
      return;
    }
    toast('引用指向的任务已不存在');
  }, [app, doc, model, rows, toast]);

  // ─── 标题与正文双向同步 ───
  const onTitle = (next: string, kind = 'typing') => {
    if (!doc) return;
    pushHistory(histRef.current, id, { title: doc.title, body: doc.body }, kind);
    markDirty();
    saveDoc(id, { title: next });
  };

  const onBody = (next: string, kind = 'op') => {
    if (!doc) return;
    pushHistory(histRef.current, id, { title: doc.title, body: doc.body }, kind);
    markDirty();
    saveDoc(id, { body: next });
  };

  // 旁路三件套（打开来源原文 / 关闭自己 / 下拉任务预览原文）抽到 task-beside.ts（行数门禁）
  const { openParentBeside, closeBesideSelf, openTaskBeside } = useBesideOps({
    parentRef, model: model ?? null, appModel: app.model ?? null, toast, topicKey, tabId,
  });

  const pickAtt = (accept: string) => {
    if (fileAttRef.current) fileAttRef.current.accept = accept;
    fileAttRef.current?.click();
  };

  // 评论任务并排打开原文（#37，默认 Ctrl/⌘ ⇧ O，键位可配）——编辑态也放行
  useEffect(() => {
    if (!parentRef || beside) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (isKeyCapture()) return;
      if (!matchesBinding(e, activeBinding('task.openParent'))) return;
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
    <div className={`mdw${beside ? ' is-beside' : ''}`} data-mode="split" ref={panelRef}>
      {dialogNode}
      {preview && <PreviewModal state={preview} onClose={() => setPreview(null)} />}
      {beside && <BesideHeader onClose={closeBesideSelf} />}
      <div className="mdw-main">
        <div className="mdw-top">
          {/* #254：顶条换 VS Code 式面包屑（命名空间 > 组/目录 > 任务；点段弹同级、
              悬浮出复制钮）。不再显示标题行——原 mdw-path 的「目录已不存在」信号
              下沉到这一行保留。状态徽标走全应用统一的 StatusTag，口径同侧栏/任务链。 */}
          <VscCrumbs onPreviewTask={openTaskBeside} />
          {taskRow ? <StatusTag t={taskRow} /> : null}
          {topic?.cwdExists === false && (
            <span
              className="mdw-top-note"
              title="工作目录不存在，任务仍在库内"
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
          showMark
          pluginCtx={pluginCtx}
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

        {/* 正文编辑器：PM 单一实时文档 */}
        <PmEditorHost
          ref={articleRef}
          writable
          savedIndex={blocks}
          title={doc.title}
          body={doc.body}
          onTitle={onTitle}
          onBody={onBody}
          anchorMarks={anchorMarks}
          onAnchorClick={(cid) => {
            if (!app.openPage) return;
            const name = `#${cid}`;
            if (groupAnchored) app.openPage({ groupId, task: String(cid), name });
            else app.openPage({ dirKey: topicKey, task: String(cid), name });
          }}
          attachments={refAtts.length ? [...doc.attachments, ...refAtts] : doc.attachments}
          docKey={id}
          editorApiRef={editorApiRef}
          onFiles={addFiles}
          onTextSel={onEditorTextSel}
          onSave={submit}
          onCloseSelMenu={closeSelMenu}
          onQuoteClick={openQuoteBeside}
          onOpenMention={openMention}
          attachHost={{
            host: 'task',
            hostId: Number(task),
            hostCwd: topic?.cwd,
            allow: { file: true, url: true, folder: true, task: true, ref: true, repo: true },
            taskOptions: groupAnchored
              ? undefined
              : (topic?.tasks || []).map((t: LocalTask) => ({
                  id: t.id,
                  text: t.text,
                  status: t.status,
                  taskId: Number((t as LocalTask & { rowId?: number }).rowId) || 0,
                  topicKey,
                })),
            scope: {
              // 组锚定页的「当前 topic」是组：任务按组域取（与文档同一范围）；
              // 目录页才收窄到本队列。
              topicKey: groupAnchored ? undefined : topicKey,
              repoKey: pretaskScope.repoKey || undefined,
              groupKey: pretaskScope.groupKey || undefined,
              excludeTaskId: task,
            },
            onOpenTask: (tk, seq) => {
              const m = model || app.model;
              if (!m || !tk || !seq) return;
              openBesideMain(m, {
                component: 'page',
                name: `原文 #${seq}`,
                config: { dirKey: tk, task: String(seq) },
              });
            },
            onOpenDoc: (refId) => {
              const m = model || app.model;
              if (!m) return;
              openBesideMain(m, { component: 'doc', name: '文档', config: { docId: 'ref:' + refId } });
            },
          }}
        />

        <DockPanel
          dockOpen={dockOpen} dockTab={dockTab} dockH={dockH} dockRef={dockRef} dockMax={dockMax}
          showDockTab={showDockTab} onDockDragStart={onDockDragStart} toggleDockMax={toggleDockMax} setDockOpen={setDockOpen}
          canShowGoalLog={canShowGoalLog} goalLog={goalLog} openGoalLog={openGoalLog}
          task={task} topic={topic} topicKey={topicKey} model={model || null} app={app}
          refreshLocal={refreshLocal}
          attachAreaRef={attachAreaRef} reviewBarRef={reviewBarRef}
          taskRow={taskView} ackHtml={ackHtml}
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
          // 开面板前先快照选区锚：面板一开，编辑器里的选区就没了
          const anchor = captureAnchor();
          openComposer(m, {
            mode: 'comment',
            quote,
            taskLabel: task != null ? '#' + task : '',
            taskTitle: String(doc?.title || '').replace(/^#+\s*/, ''),
            src: { dirKey: topicKey || dirKey || '', task: String(task), name: `原文 #${task}`, anchor },
            onSubmit: (payload: { text?: string; attachments?: Attachment[]; inserts?: string }) => submitCommentInPlace({ ...payload, quote }),
          });
          closeSelMenu();
        }}
        onCopy={() => {
          const payload = selMenu?.markdown || editorApiRef.current?.copySelection?.() || lastSel.current || selMenu?.text || '';
          navigator.clipboard?.writeText(payload);
          toast('已复制');
          closeSelMenu();
        }}
        onDelete={() => {
          const ok = editorApiRef.current?.deleteSelection?.();
          toast(ok ? '已删除选区（Ctrl+Z 可撤销）' : '选区已失效');
          closeSelMenu();
        }}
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
