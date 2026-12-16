// 验收反馈 / 划选评论动作（#75、#79、#104）。
import { useCallback, useRef } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { Actions } from 'flexlayout-react';
import type { Model } from 'flexlayout-react';
import { findTaskItem, getTaskBlocks, postFeedback } from './api.js';
import { useToast } from '../../components/toast/index.jsx';
import { openComposer } from '../../components/md/composer/composer-launch.js';
import { persistAtt } from '../../components/md/attachments/attachments.js';
import type { Attachment } from '../../components/md/attachments/attach-common.js';
import { titleFromMd, liveBodyBlocks } from '../../modules/md/md-parse.js';
import { makeAnchor, resolveAnchor } from '../../../../shared/blocks/index.js';
import type { BlockAnchor } from '../../../../shared/blocks/index.js';
import { docIdOf, saveDoc, scopeOf } from '../../modules/md/doc-store.js';
import { FEEDBACK_HEADING } from '../../modules/board/feedback-text.js';
import type { LocalTask, LocalTopic } from '../../types.js';
import type { AppSlice, DocState, EditorApi, Guard } from './task-utils.js';
import type { SelectionInfo } from '../../components/md/editor/types.js';

/** 评论编辑面板回传的内容（composer 尚未类型化，按本文件用到的字段收口）。 */
interface FeedbackPayload {
  text?: string;
  attachments?: Attachment[];
  inserts?: string;
  quote?: string;
}

interface UseFeedbackArgs {
  doc: DocState | null;
  task: string;
  taskRow: LocalTask | null;
  topicKey: string;
  topic: LocalTopic | null;
  dirKey?: string;
  groupAnchored: boolean;
  groupId?: string;
  app: AppSlice;
  model: Model | null;
  tabId?: string;
  refreshLocal?: () => Promise<void>;
  closeSelMenu: () => void;
  lastSel: RefObject<string>;
  selMenu: SelectionInfo | null;
  setDirty: Dispatch<SetStateAction<boolean>>;
  guard: Guard;
  /** 正文编辑器句柄：开评论面板前先快照选区锚（面板一开选区就没了） */
  editorApiRef?: RefObject<EditorApi | null> | null;
}

/**
 * 引文 → 评论锚：索引取不到 / 引文找不到块就安静返回 undefined（评论不因锚失败）。
 * 有选区快照（#381）就先按快照的块 ID 解析——跨段划选时整段引文在单块里搜不到。
 */
async function anchorOfComment(
  quoteText: string,
  cwd: string | undefined,
  task: string,
  body: string,
  snapshot?: BlockAnchor | null,
): Promise<BlockAnchor | undefined> {
  try {
    const bq = `cwd=${encodeURIComponent(cwd || '')}&id=${Number(task)}`;
    const blk = await getTaskBlocks(bq);
    const texts = liveBodyBlocks(body);
    const target = { kind: 'task', id: String(blk.taskId ?? blk.id) };
    if (snapshot) {
      const hit = resolveAnchor(snapshot, blk.blocks, texts);
      if (hit.blockId && hit.seq != null) {
        return makeAnchor({
          blockId: hit.blockId,
          text: texts[hit.seq] || '',
          start: hit.range?.start ?? snapshot.range?.start ?? 0,
          end: hit.range?.end ?? snapshot.range?.end ?? 0,
          target,
        });
      }
    }
    if (!quoteText) return undefined;
    const hit = resolveAnchor({ quote: { exact: quoteText } }, blk.blocks, texts);
    if (hit.blockId && hit.range && hit.seq != null) {
      return makeAnchor({
        blockId: hit.blockId,
        text: texts[hit.seq] || '',
        start: hit.range.start,
        end: hit.range.end,
        target,
      });
    }
  } catch {
    /* quote-only（旧行为） */
  }
  return undefined;
}

export function useFeedback({
  doc, task, taskRow, topicKey, topic, dirKey,
  groupAnchored, groupId, app, model, tabId, refreshLocal,
  closeSelMenu, lastSel, selMenu, setDirty, guard, editorApiRef,
}: UseFeedbackArgs) {
  const toast = useToast();
  // 划选锚的快照槽：openComposer 之后编辑器选区/焦点都可能变化，必须开面板前取。
  const selAnchorRef = useRef<BlockAnchor | null>(null);

  /** 开评论面板前调用：把当前选区算成块锚存下（多块划选也锚得住首块的一段）。 */
  const captureAnchor = useCallback((): BlockAnchor | null => {
    const a = editorApiRef?.current?.selectionAnchor?.() ?? null;
    selAnchorRef.current = a;
    return a;
  }, [editorApiRef]);

  /** 服务端当前任务（#79）：评论/反馈的 base 以**盘上正文**为准——会话 doc 可能过期。 */
  const fetchServerTask = useCallback(async () => {
    if (task == null) return null;
    const q = `cwd=${encodeURIComponent(topic?.cwd || '')}&id=${Number(task)}`;
    return findTaskItem(q).catch(() => null);
  }, [task, topic?.cwd]);

  /** 反馈：开一块 **md 编辑面板** 写意见；提交后**新建一条任务**（forkOf 指回本条），原任务不动。 */
  const openFeedback = useCallback(() => {
    const m = model || app.model;
    if (!m) return;
    openComposer(m, {
      mode: 'feedback',
      taskLabel: task != null ? '#' + task : '',
      taskTitle: String(doc?.title || '').replace(/^#+\s*/, ''),
      // 引用（#105）：反馈针对的是**上轮总结**；没有就退回原任务正文开头
      prevQuote: String(taskRow?.roundSummary || '').trim()
        || String(doc?.body || '').trim().slice(0, 400),
      // 原文定位（#107）：点引用区在右侧并排打开这条任务的原文
      src: { dirKey: topicKey || dirKey || '', task: String(task), name: `原文 #${task}` },
      onSubmit: (payload: FeedbackPayload) => spawnFeedbackTask(payload),
    });
  }, [model, app.model, task, doc, taskRow, topicKey, dirKey]);

  /** 验收反馈 → 派生下一轮（#75）：**交给服务端**拼正文与建任务。 */
  const spawnFeedbackTask = useCallback(({ text: fbRaw, attachments = [], inserts = '' }: FeedbackPayload = {}) => {
    const fb = String(fbRaw || '').trim();
    closeSelMenu();
    if (!fb && !(attachments && attachments.length)) {
      toast('写一下反馈');
      return;
    }
    if (task == null) {
      toast('先选中一条任务再反馈');
      return;
    }
    const title = doc?.title || `#${task}`;
    guard(async () => {
      // 走 `localtask.feedback`：服务端在**盘上最新正文**上追加轮次 callout，顺链走到链尖、
      // 定格父任务、回执 before/moved —— 客户端拼装在「旧任务已被取代」时会把反馈挂到死节点上，
      // 也拿不到回执。只把客户端独有的输入（编辑器插入的片段 / 附件）一并带上。
      const feedbackBody = [fb || '（见附件）', inserts].filter(Boolean).join('');
      const res = await postFeedback({
        cwd: topic?.cwd,
        id: Number(task),
        kind: 'feedback',
        feedback: feedbackBody,
        feedbackHeading: FEEDBACK_HEADING,
        feedbackBold: true,
        attachments: (attachments || []).map((a: Attachment) => ({
          id: a.id,
          name: a.name,
          type: a.type,
          size: a.size,
          url: a.url || '',
        })),
      });
      const newId = String(res?.task?.id ?? res?.id ?? '');
      if (!newId) {
        toast('反馈已提交，但未拿到新任务编号');
        refreshLocal?.();
        return;
      }
      const landedKey = res?.key || topicKey;
      // 正文以服务端返回为准（它才是拼装者）；落进 doc-store 供任务页直接打开
      const finalText = String(res?.task?.text ?? '');
      if (finalText) {
        saveDoc(docIdOf(scopeOf(landedKey), newId), { title: titleFromMd(finalText), body: finalText });
      }
      if (attachments?.length) persistAtt(newId, attachments);
      toast(`已反馈「${title}」→ 新任务 #${newId}`);
      refreshLocal?.();
      // 反馈新任务继承原任务的组语义 —— 组锚定页就留在组里开
      if (app.openPage) {
        if (groupAnchored) app.openPage({ groupId, task: newId, name: `${title.slice(0, 24)}（反馈）` });
        else app.openPage({ dirKey: landedKey, task: newId, name: `${title.slice(0, 24)}（反馈）` });
      }
    });
  }, [doc, task, topic, topicKey, groupAnchored, groupId, app, refreshLocal, closeSelMenu, guard, toast]);

  /** 划选评论 → 派生评论任务（#172：原任务保持活着不取消，新任务只记录这条批注）。
   *  #380：引文可为空——工具区「评论」无选区时默认评整篇（不留「锚定」块）。 */
  const submitCommentInPlace = useCallback(({ text: fbRaw, attachments = [], inserts = '', quote }: FeedbackPayload = {}) => {
    const fb = String(fbRaw || '').trim();
    const quoteText = String(quote || lastSel.current || '').trim();
    closeSelMenu();
    if (!fb && !(attachments && attachments.length)) {
      toast('写一下要提的问题');
      return;
    }
    if (task == null) {
      toast('先选中一条任务再评论');
      return;
    }
    const title = doc?.title || `#${task}`;
    guard(async () => {
      // 正文由**服务端**统一拼（与 feedback 派生同一条路）：父任务正文不再复制进评论正文，
      // 客户端也不自拼——客户端那份会把原文带回来，两套拼装迟早分叉。
      const feedbackBody = [fb || '（见附件）', inserts].filter(Boolean).join('');
      // 评论锚（P3）：有引文或开面板前的选区快照才造锚；整篇评论（#380）两者皆无
      // → 不造锚、也不去取块索引。拿不到索引 / 找不到块就安静退化成 quote-only。
      let anchor: BlockAnchor | undefined;
      try {
        const snapshot = selAnchorRef.current;
        anchor = quoteText || snapshot
          ? await anchorOfComment(quoteText, topic?.cwd, String(task), doc?.body || '', snapshot)
          : undefined;
      } finally {
        selAnchorRef.current = null;
      }
      const res = await postFeedback({
        cwd: topic?.cwd,
        id: Number(task),
        kind: 'comment',
        quote: quoteText,
        ...(anchor ? { anchor } : {}),
        feedback: feedbackBody,
        attachments: (attachments || []).map((a: Attachment) => ({
          id: a.id,
          name: a.name,
          type: a.type,
          size: a.size,
          url: a.url || '',
        })),
      });
      // 回写后的正文以服务端为准刷回编辑器（服务端拼装时新段只有服务端知道）
      const landedKey = res?.key || topicKey;
      const sameId = String(res?.task?.id ?? task);
      const finalText = String(res?.task?.text ?? '');
      if (finalText) {
        saveDoc(docIdOf(scopeOf(landedKey), sameId), { title: titleFromMd(finalText), body: finalText });
      }
      if (attachments?.length) persistAtt(sameId, [...(doc?.attachments || []), ...attachments]);
      if (model && tabId && landedKey !== topicKey) {
        model.doAction(Actions.updateNodeAttributes(tabId, { config: { dirKey: landedKey, task: sameId } }));
      }
      setDirty(false);
      toast(`已把评论写进「${title}」#${sameId}`);
      refreshLocal?.();
    });
  }, [doc, task, topic, topicKey, model, tabId, refreshLocal, closeSelMenu, lastSel, setDirty, guard, toast, fetchServerTask]);

  /** 工具栏「评论」（#104）：有选区就评那段，无选区默认评整篇（#380）。
   *  新开 md 编辑面板；引文为空时面板顶部标「整篇文章」。 */
  const openCommentFromToolbar = useCallback(() => {
    const anchor = captureAnchor();
    const live = String(window.getSelection() || '').trim();
    const quote = live || (selMenu?.text ? String(selMenu.text) : '');
    // 无选区 = 整篇评论：必须**清空** lastSel，否则提交时会退回上一次的选区引文
    lastSel.current = quote;
    const m = model || app.model;
    if (!m) return;
    openComposer(m, {
      mode: 'comment',
      quote,
      taskLabel: task != null ? '#' + task : '',
      taskTitle: String(doc?.title || '').replace(/^#+\s*/, ''),
      // 引用区可点 → 右侧显示被评论的那一段（锚随面板带过去，面板自己解析）
      src: { dirKey: topicKey || dirKey || '', task: String(task), name: `原文 #${task}`, anchor },
      onSubmit: (payload: FeedbackPayload) => submitCommentInPlace({ ...payload, quote }),
    });
    closeSelMenu();
  }, [doc, task, topicKey, dirKey, model, app.model, lastSel, selMenu, submitCommentInPlace, closeSelMenu, captureAnchor]);

  return {
    fetchServerTask, openFeedback, spawnFeedbackTask, submitCommentInPlace, openCommentFromToolbar,
    captureAnchor,
  };
}
