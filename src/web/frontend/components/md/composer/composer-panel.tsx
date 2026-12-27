// 评论 / 反馈编辑面板（#104）：工作区里新开的一块 **md 编辑页**。
//
// 顶部：模式徽标 + 引用信息（评论 = 被引用的那段话；反馈 = 「反馈 #xx 的任务」）。
// 中部：完整 md 编辑器（与任务正文同一套 live 块编辑器，粘贴/拖图片即附件）。
// 底部：信息面板 + 状态栏（#382 外壳，#383 与任务正文编辑器同 tab 集：附件 / check /
//       反馈 / 插件 gettask 区块）+ 状态栏（同一套 dock）。
//
// 提交逻辑在任务页那边（带会话状态），这里按 token 取回回调——见 composer-launch.js。
import { useCallback, useMemo, useRef, useState } from 'react';
import PmEditorHost from '../pm/pm-editor-host.jsx';
import { filesToAttachments } from '../attachments/attachments.js';
import { droppedFiles } from '../../attach/upload.js';
import { insertAttachmentSnippet } from '../../../modules/md/md-parse.js';
import { composerOf, restoreComposerSource } from './composer-launch.js';
import { useSaveScope } from '../../../modules/use-save-scope.js';
import { useTaskDetail } from '../../../modules/task/use-task-detail.js';
import { ComposeDockPanel, ComposeStatusBar } from './composer-dock.js';
import type { ComposeTaskCtx } from './composer-dock.js';
import { useDock } from '../../../page/dir/task-dock.js';
import { useGoal } from '../../../page/dir/task-goal.js';
import { useGetTaskPlugins } from '../../../page/dir/task-plugin-dock.jsx';
import { renderMarkdownHtml } from '../../../page/dir/task-utils.js';
import type { ComposerSrc } from './composer-launch.js';
import { useApp } from '../../../app-context.jsx';
import { useToast } from '../../toast/index.jsx';
import { openBesideMain } from '../../../workspace.js';
import type { Attachment } from '../attachments/attach-common.js';
import type { LocalTask, LocalTopic } from '../../../types.js';
import '../../../modules/md/style.css';

interface ComposePanelProps {
  token: string;
  mode?: string;
  quote?: string;
  prevQuote?: string;
  taskLabel?: string;
  taskTitle?: string;
  src?: ComposerSrc | null;
}

export default function ComposePanel({
  token,
  mode = 'comment',
  quote = '',
  prevQuote = '',
  taskLabel = '',
  taskTitle = '',
  src = null,
}: ComposePanelProps) {
  const app = useApp();
  const toast = useToast();
  const [body, setBody] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  // 隐藏文件 input：右上「＋」添加文件走它（附件直接进附件区）
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const isFeedback = mode === 'feedback';
  // 底部信息面板（#382）：命名空间 'compose'，与任务页 / 文档页各记各的高度与开合
  const dock = useDock('compose', true);

  // ─── dock 的数据面（#383）：评论 / 反馈针对的那条任务 ───
  // 任务页的 dock 有 附件 / check / 反馈 / 插件区块；这里用来源任务（src）把后三者
  // 接回来，tab 集合与信息都跟正文编辑器一致。队列快照来自全局 app.rows。
  const srcTopicKey = String(src?.dirKey || '');
  // 任务号只认数字：来源页没选中任务时传下来的是 "undefined" 之类，
  // 拿它去取插件区块只会得到空壳 tab（看着有功能、点进去什么都存不上）。
  const srcTaskId = /^\d+$/.test(String(src?.task ?? '')) ? String(src?.task) : '';
  const topic = useMemo<LocalTopic | null>(
    () => (app.rows || []).find((r) => r.key === srcTopicKey) || null,
    [app.rows, srcTopicKey]
  );
  const taskRow = useMemo<LocalTask | null>(
    () => (topic?.tasks || []).find((t) => String(t.id) === srcTaskId) || null,
    [topic, srcTaskId]
  );
  // 列表 lite 不带回填正文：按需取来源任务这一条（dock 里的完成总结用全文）
  const detail = useTaskDetail(srcTopicKey, srcTaskId || null);
  const taskView = useMemo<LocalTask | null>(
    () => (taskRow && detail && Number(detail.id) === Number(taskRow.id)
      ? { ...taskRow, roundSummary: String(detail.roundSummary ?? taskRow.roundSummary ?? '') }
      : taskRow),
    [taskRow, detail]
  );
  const { goalLog, canShowGoalLog, loadGoalLog } = useGoal({ id: 'compose-' + token, topicKey: srcTopicKey, task: srcTaskId, taskRow: taskView });
  // 插件 gettask 区块（目录要求 / 技能引用…）：与任务页同一份声明，按来源任务取
  const pluginTabs = useGetTaskPlugins({ enabled: !!srcTaskId, taskId: srcTaskId, topicKey: srcTopicKey });
  const { showDockTab } = dock;
  // 与任务页 openGoalLog 同口径：点 check 顺手重读一轮日志（编辑页开着时来源任务可能刚被 check 过）
  const openCheck = useCallback(() => {
    showDockTab('check');
    loadGoalLog();
  }, [showDockTab, loadGoalLog]);
  const ackHtml = useMemo(
    () => (taskView?.roundSummary ? renderMarkdownHtml(taskView.roundSummary) : ''),
    [taskView?.roundSummary]
  );
  const taskCtx = useMemo<ComposeTaskCtx | null>(
    () => (srcTaskId
      ? { taskId: srcTaskId, topicKey: srcTopicKey, topic, taskRow: taskView, app, goalLog, canShowGoalLog, ackHtml }
      : null),
    [srcTaskId, srcTopicKey, topic, taskView, app, goalLog, canShowGoalLog, ackHtml]
  );

  // 收尾：把**来源面板**放回主区（#106）——主区是单面板位，评论页把任务页
  // 顶掉了；不放回去主区就空掉，只剩侧边栏。撤销栈一并销号（防泄漏）。
  const finish = () => {
    restoreComposerSource(app.model, token);
  };

  const onBody = (next: string) => setBody(next);

  const submit = async () => {
    const text = String(body || '').trim();
    if (!text && !attachments.length) {
      toast(isFeedback ? '写一下要改的地方' : '写一下要提的问题');
      return;
    }
    const h = composerOf(token);
    if (!h || !h.onSubmit) {
      toast('提交入口已失效（来源页面已关闭）');
      return;
    }
    setBusy(true);
    try {
      await h.onSubmit({ text, attachments, inserts: '' });
      finish();
    } catch (e) {
      toast(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  // 编辑器里粘贴 / 拖图片 = 附件（沿用任务正文的通道：正文留 ![]() 片段 + 附件列表）
  const onFiles = async (fileList: File[]) => {
    if (!fileList || !fileList.length) return;
    const { items, imageInserts, fileInserts } = await filesToAttachments(fileList);
    const snippet = [...imageInserts, ...fileInserts].join('');
    if (snippet) setBody((b) => insertAttachmentSnippet(b, snippet, {}).body);
    if (items.length) setAttachments((a) => [...a, ...items]);
  };

  // ─── 拖文件进面板任意区域即附件（#389）───
  // 编辑器里的 drop 由 PM handleDrop 接（走同一条 onFiles）；这里兜住编辑器外的
  // 区域（头部 / 引用区 / 底部 dock）。PM 接手的 drop 会 preventDefault，看到
  // defaultPrevented 就跳过，避免同一批文件加两次；dragleave 在进出子元素时成对
  // 触发，计数器归零才算真离开，防高亮抖动。
  const dragDepth = useRef(0);
  const [dragOver, setDragOver] = useState(false);
  const dragHasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const onDragEnter = (e: React.DragEvent) => {
    if (!dragHasFiles(e)) return;
    dragDepth.current += 1;
    setDragOver(true);
  };
  const onDragOver = (e: React.DragEvent) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault(); // 不拦 dragover，编辑器外的区域根本不会派发 drop
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDragOver(false);
  };
  const onDrop = (e: React.DragEvent) => {
    dragDepth.current = 0;
    setDragOver(false);
    const handled = e.defaultPrevented;
    e.preventDefault(); // 兜底：别让浏览器直接打开被拖的文件
    if (handled) return;
    const files = droppedFiles(e);
    if (files.length) void onFiles(files);
  };

  // 点引用区 → 右侧并排打开「引用原文」面板（#381：直接显示**被引用的那一段**，
  // 不再打开整条原文让人自己找；面板里也有「打开原文」。旧评论没有锚就只显示引文）。
  const openOriginal = () => {
    const m = app.model;
    if (!m || !src || !src.task) return;
    openBesideMain(m, {
      component: 'quote',
      name: '引用原文',
      config: {
        dirKey: src.dirKey,
        task: String(src.task),
        anchorJson: src.anchor ? JSON.stringify(src.anchor) : '',
        quote: isFeedback ? prevQuote : quote,
      },
    });
  };
  const canOpenOriginal = !!(src && src.task);
  // Ctrl/⌘+S 落到这块评论页就提交（等价底部「提交」），不再交给浏览器存网页
  const panelRef = useSaveScope(() => { void submit(); });

  return (
    <div
      className={'cmp' + (dragOver ? ' is-dragover' : '')}
      ref={panelRef}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="cmp-head">
        <span className={'cmp-tag' + (isFeedback ? ' is-fb' : '')}>{isFeedback ? '反馈' : '评论'}</span>
        <div className="cmp-ctx">
          {isFeedback ? (
            <span className="cmp-ctx-line" title={taskTitle || ''}>
              反馈 {taskLabel || ''} 的任务{taskTitle ? ` · ${taskTitle}` : ''}
            </span>
          ) : (
            <span className="cmp-ctx-line">对本任务提出问题</span>
          )}
        </div>
        <span className="grow" />
        <button
          type="button"
          className="btn ghost sm"
          onClick={finish}
          disabled={busy}
        >
          关闭
        </button>
        <button type="button" className="btn sm" onClick={submit} disabled={busy}>
          {isFeedback ? '提交反馈' : '提交评论'}
        </button>
      </div>
      {/* 引用段（#105）：引用是**页面里的一段引用**——评论 = 被评论的那段话；
          反馈 = 上轮总结（没有就退回原任务正文）。#107：引用区**可点**，点在右侧并排打开原文。 */}
      {isFeedback ? (
        <div className="cmp-quote-wrap">
          <div className="cmp-quote-cap">
            之前的引用
            {canOpenOriginal && (
              <button type="button" className="cmp-quote-cmp" onClick={openOriginal} title="并排显示原文">
                对照原文 ↗
              </button>
            )}
          </div>
          {canOpenOriginal ? (
            <button type="button" className="cmp-quote" onClick={openOriginal} title="并排显示原文">
              {prevQuote || '（这条任务还没有可引用的上轮总结）'}
            </button>
          ) : (
            <div className="cmp-quote">{prevQuote || '（这条任务还没有可引用的上轮总结）'}</div>
          )}
        </div>
      ) : quote ? (
        <div className="cmp-quote-wrap">
          <div className="cmp-quote-cap">
            引用
            {canOpenOriginal && (
              <button type="button" className="cmp-quote-cmp" onClick={openOriginal} title="并排显示原文">
                对照原文 ↗
              </button>
            )}
          </div>
          {canOpenOriginal ? (
            <button type="button" className="cmp-quote" onClick={openOriginal} title="并排显示原文">
              {quote}
            </button>
          ) : (
            <div className="cmp-quote">{quote}</div>
          )}
        </div>
      ) : (
        /* #380：工具区直接点评论（没划选）→ 针对整篇文章，不写「锚定」引文 */
        <div className="cmp-quote-wrap">
          <div className="cmp-quote-cap">范围</div>
          <div className="cmp-quote">整篇文章</div>
        </div>
      )}
      <div className="cmp-body">
        <PmEditorHost
          writable
          title=""
          body={body}
          onBody={onBody}
          attachments={attachments}
          docKey={'compose-' + token}
          onFiles={onFiles}
          onSave={submit}
          hideTitle
        />
      </div>

      {/* ─── 底部信息面板 + 状态栏（#382 外壳，#383 补齐 check / 反馈 / 插件区块）─── */}
      <ComposeDockPanel
        dock={dock}
        attachments={attachments}
        onRemove={(aid) => setAttachments((a) => a.filter((x) => x.id !== aid))}
        onAddFile={() => fileRef.current?.click()}
        taskCtx={taskCtx}
        plugins={pluginTabs.entries}
        pluginState={pluginTabs}
        onOpenCheck={openCheck}
      />
      <ComposeStatusBar
        dock={dock}
        count={attachments.length}
        taskCtx={taskCtx}
        plugins={pluginTabs.entries}
        onOpenCheck={openCheck}
      />

      <input
        ref={fileRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          // ⚠️ 先拷贝再清 value：`e.target.files` 是活的 FileList，`value = ''`
          // 会把它清空（引用还在、length 归零）——先清后读就一个文件都拿不到。
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}
