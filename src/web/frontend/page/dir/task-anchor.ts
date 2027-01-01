// 任务页的评论锚能力（P3）：正文块索引 + 「定位」跳转 + 原文里的评论标记。
//
// 三块都只服务「评论锚」这一条链：
//   · 块索引 —— PM 内核挂载时把**持久块 ID**挂回节点（否则锚命中不了）；
//   · 定位跳转 —— 链面板点评论的「定位」→ 解析锚 → 滚到那块并闪一下；
//   · 原文标记 —— 反向：本文档里被评论的那段文字标出来（虚线下划线）并可点回那条评论。
//
// 单独成文件的原因：task.tsx 被行数门禁盯着（≤600 干净 / >600 需登记），
// 这几块约 100 行，拆出去页面文件刚好回到宽松区。
import { useEffect, useMemo, useState } from 'react';
import type { RefObject } from 'react';
import { liveBodyBlocks } from '../../modules/md/md-parse.js';
import { onAnchorJump } from '../../modules/md/doc-bus.js';
import { resolveAnchor } from '../../../../shared/blocks/index.js';
import type { BlockAnchor, BlockIndexRow } from '../../../../shared/blocks/index.js';
import { getTaskBlocks, getTaskChain } from './api.js';
import { findChainNodeWithParent, findTaskRefByRowId } from './task-utils.js';
import { openBesideMain } from '../../workspace.js';
import type { Model } from 'flexlayout-react';
import type { LocalTopic } from '../../types.js';
import type { ChainApi, ChainTreeNode } from './task-utils.js';
import type { EditorApi } from './task-utils.js';

/** 块索引为空时的稳定引用（useMemo 依赖用，避免每次渲染新建数组）。 */
const EMPTY_BLOCK_ROWS: BlockIndexRow[] = [];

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
 * 块 ID 交编辑器装饰高亮（现役 PM 栈），`.mdw-lp-block[data-i]` 只作旧栈兜底——
 * 「找不到锚定段落」的原样就是只查了旧 DOM。 */
interface JumpCtx {
  task?: number | string | null;
  rowId?: number | string | null;
  topicKey?: string;
  body?: string;
  /** 本页正文的块索引（useBodyBlocks 已经拉过；跳转直接用它，不再多发一次请求） */
  blocks?: BlockIndexRow[];
  editorApiRef?: RefObject<EditorApi | null> | null;
  articleRef?: RefObject<HTMLDivElement | null>;
  toast: (msg: string) => void;
}

/** 编辑器/块索引就绪的等待上限：跨任务定位时目标页刚挂载，API 与节点都要等 */
const JUMP_WAIT_MS = 2500;
const JUMP_RETRY_MS = 80;

/** 页面还差正文或块索引：本次不跳，等 pending effect 在数据到位后重来。 */
function jumpReady(ctx: JumpCtx): boolean {
  return !!ctx.blocks?.length && !!String(ctx.body || '').trim();
}

/** 闪光直到编辑器就绪；成功返回 true，超时返回 false。 */
async function flashWhenReady(blockId: string, seq: number | null, ctx: JumpCtx): Promise<boolean> {
  const deadline = Date.now() + JUMP_WAIT_MS;
  for (;;) {
    if (blockId && ctx.editorApiRef?.current?.flashBlock?.(blockId)) return true;
    // 旧实时预览兜底（块序号）：现役 PM 编辑器不会走到这里
    const el = seq == null ? null : ctx.articleRef?.current?.querySelector(`.mdw-lp-block[data-i="${seq}"]`) || null;
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('is-anchor-hit');
      window.setTimeout(() => el.classList.remove('is-anchor-hit'), 1800);
      return true;
    }
    if (Date.now() >= deadline) return false;
    await new Promise((r) => setTimeout(r, JUMP_RETRY_MS));
  }
}

/** 解析锚并跳转（块索引用本页已有的，不再为跳转多发一次请求）。 */
async function runJump(a: BlockAnchor, ctx: JumpCtx): Promise<void> {
  if (!jumpReady(ctx)) return;
  const rows = ctx.blocks || [];
  const texts = liveBodyBlocks(ctx.body || '');
  const hit = resolveAnchor(a, rows, texts);
  if (hit.seq == null) {
    ctx.toast('锚点已漂移：引文在正文里找不到对应段落');
    return;
  }
  const blockId = String(hit.blockId || rows[hit.seq]?.blockId || '');
  if (!(await flashWhenReady(blockId, hit.seq, ctx))) ctx.toast('找不到锚定段落');
}

/** 待执行的挂起跳转（最多一条：同一时刻只可能刚打开一个目标页）。 */
let pendingJump: { rowId: string; key: string; task: string; anchor: BlockAnchor } | null = null;

/** 跨任务定位的落点：rowId 最硬（全局唯一）；只有 seq 时用 key 限定同一队列。 */
export interface AnchorJumpTarget {
  rowId?: number | string | null;
  key?: string | null;
  task?: number | string | null;
}

/** 登记一条「等目标任务页打开后再定位」的请求（跨任务定位用）。 */
export function queueAnchorJump(target: AnchorJumpTarget | null | undefined, anchor: BlockAnchor | null | undefined): void {
  if (!anchor) return;
  const rowId = target?.rowId != null && target.rowId !== '' ? String(target.rowId) : '';
  const task = target?.task != null && target.task !== '' ? String(target.task) : '';
  if (!rowId && !task) return;
  pendingJump = { rowId, key: String(target?.key || ''), task, anchor };
}

export function useAnchorJump(ctx: JumpCtx): void {
  const { body, blocks, rowId, task, topicKey, editorApiRef, articleRef, toast } = ctx;
  const makeCtx = (): JumpCtx => ({ task, rowId, topicKey, body, blocks, editorApiRef, articleRef, toast });

  useEffect(() => {
    return onAnchorJump((detail) => {
      const a = detail.anchor as BlockAnchor | undefined;
      if (!a) return;
      // 目标另属一条任务：由打开它的一方负责（见 chain 面板的 navigate + queue）
      if (a.target?.id && rowId != null && String(a.target.id) !== String(rowId)) return;
      const c = makeCtx();
      if (!jumpReady(c)) return;
      runJump(a, c).catch((e) => toast(String((e as Error).message || e)));
    });
  }, [body, blocks, task, rowId, topicKey, editorApiRef, articleRef, toast]);

  // 挂起的跳转：别的面板先把目标任务页打开，等它的正文与块索引都就绪再滚过去
  // （事件是即时的，新页面还没挂载就收不到——必须留一份待办）。
  useEffect(() => {
    const p = pendingJump;
    if (!p) return;
    const hit = p.rowId
      ? rowId != null && p.rowId === String(rowId)
      : String(task ?? '') === p.task && String(topicKey || '') === p.key;
    if (!hit) return;
    const c = makeCtx();
    if (!jumpReady(c)) return;
    pendingJump = null;
    runJump(p.anchor, c).catch((e) => toast(String((e as Error).message || e)));
  }, [body, blocks, task, rowId, topicKey, editorApiRef, articleRef, toast]);
}

/**
 * 打开「引用原文」旁路面板：评论正文里的「> 锚定：」引用块点了走这里。
 *
 * 引文属于**锚的 target**（被评论的那条任务的全局行 id）——它不一定是链上的父节点
 * （中间可能隔着反馈轮），所以先按 rowId 在队列行里找，找不到才退回父节点。
 */
export function openQuotePanel(
  model: Model | null | undefined,
  tree: ChainTreeNode | null | undefined,
  rows: LocalTopic[] | null | undefined,
  topicKey: string | undefined,
  toast: (msg: string) => void,
): void {
  if (!model) return;
  const hit = findChainNodeWithParent(tree, (n) => !!n.current);
  const anchor = hit?.node.anchor;
  const parent = hit?.parent;
  const ref = findTaskRefByRowId(rows, anchor?.target?.id);
  const target = ref || (parent ? { key: String(parent.key || topicKey || ''), task: String(parent.id) } : null);
  if (!target) {
    toast('找不到这段引用的原文任务');
    return;
  }
  openBesideMain(model, {
    component: 'quote',
    name: '引用原文',
    config: {
      dirKey: target.key,
      task: target.task,
      anchorJson: anchor ? JSON.stringify(anchor) : '',
    },
  });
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
 *
 * **链与块索引优先复用页面已经拉过的**（useChain / useBodyBlocks）：#413 实测
 * 旧实现自己再拉一遍链+块索引，且把 body 放进依赖——正文一变就重拉，同一条反馈链
 * 被反复拉取、每次都触发一次正文整体重装饰（PM 装饰事务）。现在只在页面那条链
 * 还没定论时才兜底拉一次，且**只拉一次**；正文变化只重算标记，不重拉。
 */
export function useAnchorMarks({
  task,
  topicKey,
  body,
  chain,
  blocks,
  chainSettled,
}: {
  task?: number | string | null;
  topicKey?: string;
  body?: string;
  /** 页面已经拉到的链（useChain）；给了就直接用，不再自己发一次请求 */
  chain?: ChainApi | null;
  /** 页面已经拉到的块索引（useBodyBlocks） */
  blocks?: BlockIndexRow[];
  /** 页面那条链请求是否已定论（成功或失败） */
  chainSettled?: boolean;
}): AnchorMark[] {
  const [fallback, setFallback] = useState<{ chain: ChainApi | null; blocks: BlockIndexRow[] } | null>(null);
  useEffect(() => {
    if (task == null) {
      setFallback(null);
      return undefined;
    }
    // 页面链已到位 → 用它的；还在飞 → 等它（别并行再拉一条一样的）；
    // 定论了却没链（失败）→ 才兜底拉一次。
    if (chain || !chainSettled) return undefined;
    let cancelled = false;
    const q = `key=${encodeURIComponent(topicKey || '')}&id=${Number(task)}`;
    Promise.all([getTaskChain(q), getTaskBlocks(q)])
      .then(([c, blk]) => {
        if (cancelled) return;
        setFallback({ chain: (c as ChainApi) || null, blocks: (Array.isArray(blk?.blocks) ? blk.blocks : []) as BlockIndexRow[] });
      })
      .catch(() => {
        if (!cancelled) setFallback(null);
      });
    return () => {
      cancelled = true;
    };
  }, [task, topicKey, chain, chainSettled]);

  const chainTree = chain ?? fallback?.chain ?? null;
  // 页面块索引为空时优先兜底那份（页面那条请求失败时仍能解析锚）
  const blockRows = blocks?.length ? blocks : (fallback?.blocks ?? EMPTY_BLOCK_ROWS);
  return useMemo(() => {
    if (!chainTree) return [];
    const texts = liveBodyBlocks(body || '');
    const out: AnchorMark[] = [];
    for (const node of anchoredDescendants((chainTree as any)?.tree)) {
      const hit = resolveAnchor(node.anchor, blockRows || [], texts);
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
    return out;
  }, [chainTree, blockRows, body]);
}
