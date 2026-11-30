// 划选评论（#104、#172）——反馈搬成插件后，任务页侧只剩这一个写入口。
//
// 2026-11-30：验收反馈已做成插件（packages/plugin-feedback，占 task.dock 槽位，
// 可在设置→插件里关掉）。两者共用同一条提交路径（POST /api/localtasks/reopen），
// 差别只有 kind：
//   · 插件反馈 → kind='reopen'：已完成的任务保持原样，未完成的被新任务取代；
//   · 划选评论 → kind='comment'：旁支，父任务保持活着。
//
// 为什么评论没跟着插件走：它必须贴着**正文选区**（window.getSelection / lastSel），
// 属于宿主编辑器的一部分；插件拿不到「用户眼前这份还没保存的正文」，只能读到盘上版本。
import { useCallback } from 'react';
import type { RefObject } from 'react';
import { postReopen } from './api.js';
import { useToast } from '../../components/toast/index.jsx';
import { openComposer } from '../../components/md/composer/composer-launch.js';
import { persistAtt } from '../../components/md/attachments/attachments.js';
import type { Attachment } from '../../components/md/attachments/attach-common.js';
import { titleFromMd } from '../../modules/md/md-parse.js';
import { docIdOf, saveDoc, scopeOf } from '../../modules/md/doc-store.js';
import type { LocalTopic } from '../../types.js';
import type { AppSlice, DocState, Guard, SelMenuState } from './task-utils.js';

/** 评论编辑面板回传的内容（composer 尚未类型化，按本文件用到的字段收口）。 */
interface CommentPayload {
  text?: string;
  attachments?: Attachment[];
  inserts?: string;
  quote?: string;
}

interface UseCommentArgs {
  doc: DocState | null;
  task: string;
  topicKey: string;
  topic: LocalTopic | null;
  dirKey?: string;
  app: AppSlice;
  refreshLocal?: () => Promise<void>;
  closeSelMenu: () => void;
  lastSel: RefObject<string>;
  selMenu: SelMenuState | null;
  guard: Guard;
}

/** 附件 → reopen 接口的入参形状（只留服务端认得的字段）。 */
function attachPayloadOf(attachments: Attachment[] | undefined) {
  return (attachments || []).map((a: Attachment) => ({
    id: a.id,
    name: a.name,
    type: a.type,
    size: a.size,
    url: a.url || '',
  }));
}

export function useFeedback({
  doc, task, topicKey, topic, dirKey, app,
  refreshLocal, closeSelMenu, lastSel, selMenu, guard,
}: UseCommentArgs) {
  const toast = useToast();

  /**
   * 划选评论 → 派生评论任务（#172：原任务保持活着不取消，新任务只记录这条批注）。
   * 与插件反馈同一条提交路径，差别只有 kind='comment'（服务端据此不 tombstone 父任务）。
   */
  const submitCommentInPlace = useCallback(({ text: fbRaw, attachments = [], inserts = '', quote }: CommentPayload = {}) => {
    const fb = String(fbRaw || '').trim();
    const quoteText = String(quote || lastSel.current || '').trim();
    closeSelMenu();
    if (!fb && !(attachments && attachments.length)) {
      toast('写一下要提的问题');
      return;
    }
    if (!quoteText && !fb) {
      toast('先划选一段再评论');
      return;
    }
    if (task == null) {
      toast('先选中一条任务再评论');
      return;
    }
    const title = doc?.title || `#${task}`;
    guard(async () => {
      const feedback = [fb || '（见附件）', String(inserts || '').trim()].filter(Boolean).join('\n\n');
      const res = await postReopen({
        cwd: topic?.cwd,
        id: Number(task),
        kind: 'comment',
        quote: quoteText,
        feedback,
        attachments: attachPayloadOf(attachments),
      });
      const newId = String(res?.task?.id ?? '');
      if (!newId) {
        toast('评论已提交，但未拿到新任务编号');
        refreshLocal?.();
        return;
      }
      const landedKey = res?.key || topicKey;
      const text = String(res?.task?.text ?? '');
      if (text) saveDoc(docIdOf(scopeOf(landedKey), newId), { title: titleFromMd(text), body: text });
      if (attachments?.length) persistAtt(newId, attachments);
      toast(`已回写评论「${title}」#${newId}`);
      refreshLocal?.();
    });
  }, [doc, task, topic, topicKey, refreshLocal, closeSelMenu, lastSel, guard, toast]);

  /** 工具栏「评论」：只用当前可见选区；**新开 md 编辑面板**（#104） */
  const openCommentFromToolbar = useCallback(() => {
    const live = String(window.getSelection() || '').trim();
    const quote = live || (selMenu?.text ? String(selMenu.text) : '');
    if (!quote) {
      toast('先划选一段再评论');
      return;
    }
    lastSel.current = quote;
    const m = app.model;
    if (!m) return;
    openComposer(m, {
      quote,
      src: { dirKey: topicKey || dirKey || '', task: String(task), name: `原文 #${task}` },
      onSubmit: (payload: CommentPayload) => submitCommentInPlace({ ...payload, quote }),
    });
    closeSelMenu();
  }, [doc, task, topicKey, dirKey, app.model, lastSel, selMenu, submitCommentInPlace, closeSelMenu, toast]);

  return { submitCommentInPlace, openCommentFromToolbar };
}
