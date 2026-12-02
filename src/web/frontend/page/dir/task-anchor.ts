// 任务页的评论锚能力（P3）：正文块索引 + 「定位」跳转 + 原文里的评论标记。
//
// 三块都只服务「评论锚」这一条链：
//   · 块索引 —— PM 内核挂载时把**持久块 ID**挂回节点（否则锚命中不了）；
//   · 定位跳转 —— 链面板点评论的「定位」→ 解析锚 → 滚到那块并闪一下；
//   · 原文标记 —— 反向：本文档里被评论的那段文字标出来（虚线下划线）并可点回那条评论。
//
// 单独成文件的原因：task.tsx 被行数门禁盯着（≤600 干净 / >600 需登记），
// 这几块约 100 行，拆出去页面文件刚好回到宽松区。
import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { liveBodyBlocks } from '../../modules/md/md-parse.js';
import { onAnchorJump } from '../../modules/md/doc-bus.js';
import { resolveAnchor } from '../../../../shared/blocks/index.js';
import type { BlockIndexRow } from '../../../../shared/blocks/index.js';
import { getTaskBlocks, getTaskChain } from './api.js';
import type { EditorApi } from './task-utils.js';

/** 原文里被评论的一段（反向标记）。 */
export interface AnchorMark {
  /** 命中块的持久块 ID（PM 节点据此对位） */
  blockId: string;
  /** 块序号（块内偏移用；旧编辑器按序号找块） */
  seq: number;
  /** 块内起止偏移（源文本口径） */
  start: number;
  end: number;
  /** 评论任务编号（点击跳到那条评论） */
  cid: number;
  /** 块源文本长度：与渲染文本等长时偏移能精确对位，否则只标整块 */
  srcLen: number;
}

/**
 * 正文块索引（PM 挂载用）：持久块 ID 回到编辑器 → 评论锚能精确命中。
 * 寻址用 key 不用 cwd——cwd 可能为空（组队列），会解析到别的队列而 404。
 */
export function useBodyBlocks({
  task,
  topicKey,
}: {
  task?: number | string | null;
  topicKey?: string;
}): BlockIndexRow[] {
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
  return blocks;
}

/**
 * 评论锚「定位」跳转：解析锚 → 滚到那块并闪一下。
 * 三级降级（命中 / 引文重锚 / 漂移）；闪烁在 PM 走装饰，旧编辑器走 DOM class。
 */export function useAnchorJump({
  task,
  topicKey,
  body,
  editorApiRef,
  articleRef,
  toast,
}: {
  task?: number | string | null;
  topicKey?: string;
  body?: string;
  editorApiRef?: RefObject<EditorApi | null> | null;
  articleRef?: RefObject<HTMLDivElement | null>;
  toast: (msg: string) => void;
}): void {
  useEffect(
    () =>
      onAnchorJump(async (detail) => {
        const a = detail.anchor;
        if (!a) return;
        try {
          const q = `key=${encodeURIComponent(topicKey || '')}&id=${Number(task)}`;
          const blk = await getTaskBlocks(q);
          if (a.target?.id && blk.taskId && String(a.target.id) !== String(blk.taskId)) {
            toast('这条评论锚在另一条任务上');
            return;
          }
          const texts = liveBodyBlocks(body || '');
          const hit = resolveAnchor(a, blk.blocks, texts);
          if (hit.seq == null) {
            toast('锚点已漂移：引文在正文里找不到对应段落');
            return;
          }
          // 落点：PM 的块（data-block-id）→ live preview 的块（data-i）
          const root = articleRef?.current;
          const el =
            root?.querySelector(`[data-block-id="${hit.blockId}"]`) ||
            root?.querySelector(`.mdw-lp-block[data-i="${hit.seq}"]`) ||
            null;
          if (!el) {
            toast('找不到锚定段落');
            return;
          }
          el.scrollIntoView({ block: 'center', behavior: 'smooth' });
          const api = editorApiRef?.current;
          if (api?.flashBlock) api.flashBlock(String(hit.blockId));
          else {
            el.classList.add('is-anchor-hit');
            window.setTimeout(() => el.classList.remove('is-anchor-hit'), 1800);
          }
        } catch (e) {
          toast(String((e as Error).message || e));
        }
      }),
    [body, task, topicKey, editorApiRef, articleRef, toast],
  );
}

/** 链树里带锚的**后代**节点（评论旁支才有锚；根节点自己的锚指向别的文档，不算）。 */
function anchoredDescendants(node: any, out: any[] = []): any[] {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const n of node) anchoredDescendants(n, out);
    return out;
  }
  for (const c of node.children || []) anchoredDescendants(c, out);
  if (node.anchor) out.push(node);
  return out;
}

/**
 * 原文里的评论标记（反向）：本文档被评论的那几段 → 标记列表。
 *
 * 数据来自链（子评论节点带 anchor）+ 块索引（解析锚到块与块内偏移）。
 * 解析不中的（漂移 / 指向别的文档）直接略过——宁可少标，不标错。
 */
export function useAnchorMarks({
  task,
  topicKey,
  body,
}: {
  task?: number | string | null;
  topicKey?: string;
  body?: string;
}): AnchorMark[] {
  const [marks, setMarks] = useState<AnchorMark[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (task == null) {
      setMarks([]);
      return undefined;
    }
    const q = `key=${encodeURIComponent(topicKey || '')}&id=${Number(task)}`;
    Promise.all([getTaskChain(q), getTaskBlocks(q)])
      .then(([chain, blk]) => {
        if (cancelled) return;
        const texts = liveBodyBlocks(body || '');
        const out: AnchorMark[] = [];
        for (const node of anchoredDescendants((chain as any)?.tree)) {
          const hit = resolveAnchor(node.anchor, blk?.blocks || [], texts);
          if (!hit.blockId || hit.seq == null) continue;
          out.push({
            blockId: hit.blockId,
            seq: hit.seq,
            start: hit.range?.start ?? 0,
            end: hit.range?.end ?? 0,
            cid: Number(node.id),
            srcLen: String(texts[hit.seq] ?? '').length,
          });
        }
        setMarks(out);
      })
      .catch(() => {
        if (!cancelled) setMarks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [task, topicKey, body]);
  return marks;
}
