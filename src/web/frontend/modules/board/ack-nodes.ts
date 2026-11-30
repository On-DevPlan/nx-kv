// 任务正文的「ack 节点」抽取 —— 长任务页要能按轮次快速定位到某一段完成总结。
//
// 背景（任务 #48）：用户给了 DOM 定位器（`.doc-rail-ticks` 那个小定位轨），
// 说「这个功能可以快速定位，而对于一些反复 ack 反馈的页面，这些任务页面很长，
// 操作不便捷，想要复用这个组件，将每一次 ack 作为一个节点去快速定位」。
//
// 事实基础（历史形态）：旧版每次「反馈」会把上一轮的 ack 追加进新正文，所以老任务
// 正文里会出现多段 `## 上一轮完成总结`。任务 #34 就是 5 轮、正文 13903 字符。
// 新信封口径下历史不再进正文 —— 本模块现在只服务**存量任务**的按轮定位。
//
// 为什么不能直接用 extractMdHeadings 的标题 id：它给同名标题生成 `上一轮完成总结` /
// `-2` / `-3`… 的 id，但**实时预览态**（mdw-lp）是**逐块渲染**的——每块各自调
// renderMarkdownHtml、各有一套 usedIds，于是同名标题在 DOM 里拿到的是**重复的同一个
// id**（实测两个 `## 上一轮完成总结` 都是 id="上一轮完成总结"）。按 id 跳转会永远落在
// 第一轮。所以这里按**块序号**定位：块切分口径直接复用 md-parse 的 liveBodyBlocks
// （与实时预览渲染用的是同一个函数），序号才对得上 DOM 里的 data-i。
//
// 纯函数、零依赖（只 import 同为纯前端的 md-parse.js + 通用 callout 解析）：
// 前端取节点、单测都能用。
//
// 2026-11-30 解耦：本模块**只认 ack（完成总结）**。以前为了把「这一轮的验收反馈」
// 也收进节点，import 了 shared/feedback 的解析器并解析父任务引用行——那让 ack 依赖
// 反馈模块。现在反馈是插件，ack 是宿主，两边互不 import：反馈段 / 引用行在这里
// 只起「本轮 ack 到此结束」的作用，内容不保留。

import { liveBodyBlocks } from '../md/md-parse.js';
import { parseCalloutBlock, type CalloutHead } from '../../../../shared/callout.js';

/** 一轮 ack 节点（extractAckNodes 的出站形状）。 */
export interface AckNode {
  round: number;
  blockIndex: number;
  ackText: string;
}

/** ack 段标题（与 reopen-text.js 同口径；#144 起新正文改写轮次 callout，旧正文仍认） */
export const ACK_NODE_HEADING = '## 上一轮完成总结';

// callout 形态（#144）：`> [!NOTE] 第 N 轮 · 完成总结`。
// 只判「是不是完成总结」这一件事；反馈块（WARNING / `## 验收反馈`）在这里只是本轮的结束符。

/** 这段 callout 是不是「完成总结」（ack 唯一认的语义：类型优先，标题回退） */
function isAckHead(head: CalloutHead): boolean {
  return head.type === 'NOTE' || /完成总结/.test(head.title);
}

/** 二级标题（`## `）与非 ack callout：都表示本轮 ack 正文到此为止。 */
const SECTION_END_RE = /^##\s+/;

/**
 * 从任务正文里抽出每一轮 ack 节点。
 *
 * 两种形态都认（#144）：
 *   - 旧段名：`## 上一轮完成总结`（历史正文）
 *   - 轮次 callout：`> [!NOTE] 第 N 轮 · 完成总结`（轮次号取标题数字，没有就按顺序排）
 *
 * 本轮 ack 正文遇到 `## 二级标题` 或任何非 ack callout 即结束——后续内容（历史里的
 * 验收反馈等）一律不保留：反馈归插件，ack 不读它。
 *
 * @param {string} body 任务正文（Markdown）
 * @returns {{ round:number, blockIndex:number, ackText:string }[]}
 *   round 从 1 起。blockIndex 是该轮 ack 段标题在**正文块序列**里的序号（0 基，
 *   对应实时预览的 data-i）。
 */
export function extractAckNodes(body: unknown): AckNode[] {
  const blocks = liveBodyBlocks(String(body ?? ''));
  if (!blocks.length) return [];

  const out: AckNode[] = [];
  // cur = 正在填充的节点；inAck = 还在这一轮的 ack 正文里
  let cur: AckNode | null = null;
  let inAck = false;

  blocks.forEach((raw, i) => {
    const b = String(raw || '').trim();
    const co = parseCalloutBlock(b);
    if (co && isAckHead(co.head)) {
      // callout 完成总结块：轮次号优先取标题里的「第 N 轮」
      const rNum = co.head.round;
      cur = {
        round: Number.isFinite(rNum) && rNum > 0 ? rNum : out.length + 1,
        blockIndex: i,
        ackText: co.body,
      };
      out.push(cur);
      inAck = true;
      return;
    }
    if (b === ACK_NODE_HEADING) {
      cur = { round: out.length + 1, blockIndex: i, ackText: '' };
      out.push(cur);
      inAck = true;
      return;
    }
    // 非 ack callout / 二级标题 → 本轮到此结束（内容不保留）
    if (co || SECTION_END_RE.test(b)) {
      inAck = false;
      return;
    }
    if (!b || !cur || !inAck) return;
    cur.ackText += (cur.ackText ? '\n' : '') + b;
  });

  return out.filter((n) => n.ackText !== '');
}

/**
 * 给节点起一个短标题（轨上显示用）：取 ack 首行（去掉 markdown 记号），
 * 空则退到「第 N 轮」。过长截断。
 *
 * 入参按「本轨用到的字段」收窄（components/md/rails/ack-rail 的 AckRailNode 只有
 * round / ackText）——别把整个 AckNode 当必需。
 * @param node {round, ackText}
 * @returns 节点标题
 */
export function ackNodeTitle(node?: { round?: number; ackText?: string } | null): string {
  const first = String(node?.ackText || '')
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim())
    .find((l) => l !== '');
  if (!first) return `第 ${node?.round ?? 1} 轮`;
  const short = first.length > 24 ? `${first.slice(0, 24)}…` : first;
  return `第 ${node?.round ?? 1} 轮 · ${short}`;
}
