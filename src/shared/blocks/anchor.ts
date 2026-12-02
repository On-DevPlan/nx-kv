// 评论锚（anchor）：指向正文某一块的**可解析指针**。
//
// 三级降级（读时解析，永不丢评论）：
//   1. anchored     —— blockId 命中当前索引 → 定位到块（引文在块内再校准 range）；
//   2. re-anchored  —— blockId 失效（块被重写/重建），但引文还能在正文里找到
//                      → 按引文重新定位到块；
//   3. drifted      —— 引文也没了（内容被大改）→ 灰态，评论卡片显示引文人肉对位
//                      （Google Docs「原文本已更改」口径）。
//
// 锚里三样东西各司其职：blockId 是 O(1) 命中位；range 是块内精确位置；
// quote 是保底真相（ID 失效时靠它找回）。
import type { BlockIndexRow } from './reconcile.js';

/** 锚的解析状态。 */
export type AnchorState = 'anchored' | 're-anchored' | 'drifted';

/** 锚的数据形状（存进评论任务的 tasks.ext.ext_anchor）。 */
export interface BlockAnchor {
  /** 锚格式版本（将来改语义时按版本分流） */
  v?: number;
  /** 锚的目标正文（权威身份） */
  target?: { kind?: string; id?: string };
  /** 块 ID（16 hex） */
  blockId?: string;
  /** 块内范围（规范化块文本的偏移） */
  range?: { start?: number; end?: number };
  /** 引文（保底真相）：exact 必填，prefix/suffix 用于同文多段时消歧 */
  quote?: { exact?: string; prefix?: string; suffix?: string };
}

/** 解析结果。 */
export interface ResolvedAnchor {
  state: AnchorState;
  /** 命中的块 ID（drifted 时为 null） */
  blockId: string | null;
  /** 命中块在索引里的序号（drifted 时为 null） */
  seq: number | null;
  /** 块内范围（null = 只到块级，UI 高亮整块） */
  range: { start: number; end: number } | null;
}

const CTX = 32; // 上下文长度（prefix/suffix 各取这么多字）

/** 把 range 夹到文本长度内；非法返回 null。 */
function clampRange(
  range: { start?: number; end?: number } | undefined,
  len: number,
): { start: number; end: number } | null {
  if (!range) return null;
  const s = Math.max(0, Math.min(Number(range.start ?? 0), len));
  const e = Math.max(s, Math.min(Number(range.end ?? s), len));
  return e > s ? { start: s, end: e } : null;
}

/** 上下文打分：引文前后的上下文越像，得分越高（同文多段时选最像的那段）。 */
function contextScore(text: string, at: number, exact: string, quote: BlockAnchor['quote']): number {
  let score = 0;
  const pre = String(quote?.prefix ?? '');
  const suf = String(quote?.suffix ?? '');
  if (pre) {
    const want = pre.slice(-CTX);
    if (want && text.slice(Math.max(0, at - want.length), at) === want) score += 2;
  }
  if (suf) {
    const want = suf.slice(0, CTX);
    if (want && text.slice(at + exact.length, at + exact.length + want.length) === want) score += 2;
  }
  return score;
}

/**
 * 解析锚。
 *
 * @param anchor 锚（可能来自旧版本/手写/被截断——全部按「尽力而为」处理）
 * @param rows 当前块索引（seq 升序）
 * @param blockTexts 当前正文块（与 rows 同序；长度可与 rows 不同——以 texts 为准）
 */
export function resolveAnchor(
  anchor: BlockAnchor | null | undefined,
  rows: readonly BlockIndexRow[],
  blockTexts: readonly string[],
): ResolvedAnchor {
  const a = anchor || {};
  const exact = String(a.quote?.exact ?? '');
  const byId = new Map<string, BlockIndexRow>();
  for (const r of rows || []) byId.set(String(r.blockId), r);

  // ── 1) blockId 命中 ─────────────────────────────────────────────
  const row = a.blockId ? byId.get(String(a.blockId)) : undefined;
  if (row) {
    const seq = Number(row.seq);
    const text = String(blockTexts[seq] ?? '');
    const range = clampRange(a.range, text.length);
    if (!exact) return { state: 'anchored', blockId: String(row.blockId), seq, range };
    if (range && text.slice(range.start, range.end) === exact) {
      return { state: 'anchored', blockId: String(row.blockId), seq, range };
    }
    const at = text.indexOf(exact);
    if (at >= 0) {
      // 块还在，引文在块内挪了位 → 校准 range，仍算命中
      return { state: 'anchored', blockId: String(row.blockId), seq, range: { start: at, end: at + exact.length } };
    }
    // 块还在但引文被改掉 → 退到块级锚（高亮整块），不算漂
    return { state: 'anchored', blockId: String(row.blockId), seq, range: null };
  }

  // ── 2) 引文兜底：全文找 ─────────────────────────────────────────
  if (exact) {
    let best = -1;
    let bestScore = -1;
    for (let i = 0; i < (blockTexts || []).length; i++) {
      const text = String(blockTexts[i] ?? '');
      const at = text.indexOf(exact);
      if (at < 0) continue;
      const score = contextScore(text, at, exact, a.quote);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best >= 0) {
      const text = String(blockTexts[best] ?? '');
      const at = text.indexOf(exact);
      const hit = rows?.[best];
      return {
        state: 're-anchored',
        blockId: hit ? String(hit.blockId) : null,
        seq: best,
        range: { start: at, end: at + exact.length },
      };
    }
  }

  // ── 3) 漂移 ──────────────────────────────────────────────────────
  return { state: 'drifted', blockId: null, seq: null, range: null };
}

/**
 * 由「块 + 块内选区」造一个锚（划选评论时用；纯函数，CLI/面板共用）。
 *
 * @param blockId 块 ID
 * @param text 块的规范化文本
 * @param start/end 块内选区偏移
 */
export function makeAnchor(opts: {
  blockId: string;
  text: string;
  start: number;
  end: number;
  target?: { kind?: string; id?: string };
}): BlockAnchor {
  const text = String(opts.text ?? '');
  const start = Math.max(0, Math.min(Number(opts.start) || 0, text.length));
  const end = Math.max(start, Math.min(Number(opts.end ?? start), text.length));
  const exact = text.slice(start, end);
  return {
    v: 1,
    target: opts.target,
    blockId: String(opts.blockId || ''),
    range: { start, end },
    quote: {
      exact,
      prefix: text.slice(Math.max(0, start - CTX), start),
      suffix: text.slice(end, end + CTX),
    },
  };
}
