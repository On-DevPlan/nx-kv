// 块索引重锚（reconcile）：**ID 跟内容走**，不跟位置走。
//
// 这是「存储层修正」的本体——正文真相（markdown 文本）不变，但块的身份要在每次
// 保存后重新算出来。任何写者（面板 PM / 面板源码模式 / CLI / agent 直接改正文）
// 都不必知道块 ID 是什么：服务端拿「上次索引 + 新正文」跑一遍 reconcile，ID 自
// 己对上。
//
// 两遍：
//   pass1 · 精确 LCS（hash 相等）——插入/删除/重排都保 ID；
//   pass2 · 相似度携带（git rename detection 同款思路）——块内改一个字时 hash
//           变了但「还是那块」，靠摘要的词元包含度把 ID 跟过去。
//
// 幂等：reconcile(rows, 与 rows 同序的块) === rows（同 ID 同序）。
import { EXCERPT_MAX, blockExcerpt, blockHash, canonicalBlockText } from './hash.js';
import { newBlockId } from './id.js';

/** 索引的一行：块的身份 + 内容指纹 + 摘要（摘要只供相似度配对）。 */
export interface BlockIndexRow {
  /** 块序（0 起；每次保存重排） */
  seq: number;
  /** 块 ID（16 hex） */
  blockId: string;
  /** 规范化块的指纹 */
  hash: string;
  /** 规范化文本摘要（前 120 字），跨保存的相似度配对用 */
  excerpt: string;
}

/** reconcile 的可调项。 */
export interface ReconcileOptions {
  /** 新块的发号器（测试注入确定性 id） */
  mint?: () => string;
  /** pass2 的相似度阈值（默认 0.6） */
  threshold?: number;
  /** pass2 的长度比护栏（默认 2.5：太悬殊的两块不配对） */
  maxLengthRatio?: number;
}

const DEFAULT_THRESHOLD = 0.6;
const DEFAULT_MAX_RATIO = 2.5;

/** 精确 LCS：返回 [oldIdx, newIdx] 配对（按 oldIdx 升序）。 */
function lcsPairs(a: readonly string[], b: readonly string[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  if (!n || !m) return [];
  // dp[i][j] = a[i..] 与 b[j..] 的 LCS 长度
  const dp: number[][] = [];
  for (let i = 0; i <= n; i++) dp.push(new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++;
    else j++;
  }
  return pairs;
}

/** 词元（中文按字、英文按词）：相似度比较的辅助单位。 */
function tokens(text: string): string[] {
  return canonicalBlockText(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** 包含度：旧摘要的词元有多少出现在新块里（÷ 较短一方）。 */
function containment(oldText: string, newText: string): number {
  const a = tokens(oldText);
  const b = tokens(newText);
  if (!a.length || !b.length) return 0;
  const setB = new Set(b);
  let hit = 0;
  for (const t of a) if (setB.has(t)) hit++;
  return hit / Math.min(a.length, b.length);
}

/** 公共前缀长度。 */
function commonPrefixLen(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

/** 公共后缀长度（不与前缀重叠）。 */
function commonSuffixLen(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

/**
 * 块级相似度（0..1）：「公共前缀 + 公共后缀」占较短一方的比例。
 *
 * 为什么不用编辑距离：贵。字符级前后缀比足以覆盖真实编辑——改一个字、加一句、
 * 末尾补字，公共前缀/后缀都还在；整块重写则两头都不像（分低）。
 *
 * 旧侧只有**摘要**（前 120 字）：摘要被截断时（旧块更长）没有旧后缀可比，
 * 只按前缀算——这正是想要的：长块末尾的编辑不该动它的身份。
 */
function similarity(oldText: string, newText: string, truncated: boolean): number {
  const a = canonicalBlockText(oldText);
  const b = canonicalBlockText(newText);
  if (!a.length || !b.length) return 0;
  const pre = commonPrefixLen(a, b);
  const suf = truncated ? 0 : commonSuffixLen(a, b);
  const denom = Math.min(a.length, b.length);
  return Math.min(1, (pre + suf) / denom);
}

/**
 * 重锚：把「上次的索引」与「这次正文的块」对齐，产出新索引。
 *
 * @param oldRows 上次保存的索引（按 seq 升序；无则空数组）
 * @param newBlocks 这次正文的块（body-only 空间，顺序即正文顺序）
 * @returns 新索引（seq 重新编号；能对上的块沿用旧 ID，对不上的发新 ID）
 */
export function reconcileBlocks(
  oldRows: readonly BlockIndexRow[],
  newBlocks: readonly string[],
  opts: ReconcileOptions = {},
): BlockIndexRow[] {
  const mint = opts.mint ?? newBlockId;
  const threshold = opts.threshold ?? DEFAULT_THRESHOLD;
  const maxRatio = opts.maxLengthRatio ?? DEFAULT_MAX_RATIO;

  const texts = (newBlocks || []).map((b) => String(b ?? ''));
  if (!texts.length) return [];

  const hashes = texts.map((t) => blockHash(t));
  const excerpts = texts.map((t) => blockExcerpt(t));

  // ── pass1：精确 LCS（块数过大时放弃携带——20k 正文撑不到这个量级，纯保险） ──
  const oldHashes = oldRows.map((r) => String(r.hash || ''));
  const exact =
    oldHashes.length * hashes.length > 4_000_000
      ? []
      : lcsPairs(oldHashes, hashes);
  const carriedByNew = new Map<number, number>(); // newIdx → oldIdx
  for (const [oi, ni] of exact) carriedByNew.set(ni, oi);

  // ── pass2：相似度携带（只处理两边剩下的） ─────────────────────────
  const oldFree = oldRows.map((_, i) => i).filter((i) => !exact.some(([oi]) => oi === i));
  const newFree = texts.map((_, i) => i).filter((i) => !carriedByNew.has(i));

  const candidates: Array<{ old: number; next: number; score: number }> = [];
  for (const ni of newFree) {
    for (const oi of oldFree) {
      const oldText = String(oldRows[oi]?.excerpt ?? '');
      const oldLen = tokens(oldText).length || 1;
      const newLen = tokens(texts[ni]!).length || 1;
      const ratio = Math.max(oldLen, newLen) / Math.min(oldLen, newLen);
      if (ratio > maxRatio) continue;
      // 摘要被截断 = 旧块比摘要长（旧侧只有前缀证据）
      const truncated = oldText.length >= EXCERPT_MAX;
      const score = Math.max(similarity(oldText, texts[ni]!, truncated), containment(oldText, texts[ni]!));
      if (score >= threshold) candidates.push({ old: oi, next: ni, score });
    }
  }
  // 贪心：高分优先，一对一
  candidates.sort((x, y) => y.score - x.score || x.old - y.old || x.next - y.next);
  const usedOld = new Set<number>();
  const usedNew = new Set<number>();
  for (const c of candidates) {
    if (usedOld.has(c.old) || usedNew.has(c.next)) continue;
    usedOld.add(c.old);
    usedNew.add(c.next);
    carriedByNew.set(c.next, c.old);
  }

  // ── 产出新索引 ────────────────────────────────────────────────────
  const out: BlockIndexRow[] = [];
  for (let i = 0; i < texts.length; i++) {
    const oi = carriedByNew.get(i);
    const prev = oi === undefined ? undefined : oldRows[oi];
    out.push({
      seq: i,
      blockId: prev?.blockId || mint(),
      hash: hashes[i]!,
      excerpt: excerpts[i]!,
    });
  }
  return out;
}
