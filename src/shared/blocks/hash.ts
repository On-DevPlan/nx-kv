// 块内容指纹（hash）：同构、零依赖、确定性。
//
// 为什么不是 sha256：shared 层是同构纯层（禁 node:crypto；浏览器 SubtleCrypto 是
// 异步的，而 hash 要在**同步**保存路径里算）→ 用两路 32bit FNV 变体，输出 16 hex。
//
// 用途是「同一篇正文内的块配对」（块量级几百），**不是防篡改**——不参与任何
// 安全判据。要防篡改请用 ref_bodies.body_hash（core 层 sha256）。
import { normalizeBlockText } from './segment.js';

/**
 * 规范化块文本（**只用于 hash**，不改内容）：
 *   1. 剥 ZWSP（编辑态空块标记）；
 *   2. CRLF → LF；
 *   3. 逐行去尾随空白（#21 的空格是内容，但**只影响指纹**，正文一字不动）。
 */
export function canonicalBlockText(text: unknown): string {
  return normalizeBlockText(text)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '');
}

/** 两路 32bit FNV-1a 变体 → 16 hex（小写）。 */
function fnvPair(s: string): [number, number] {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
  }
  a = Math.imul(a ^ (a >>> 13), 0x5bd1e995) >>> 0;
  b = Math.imul(b ^ (b >>> 11), 0xc2b2ae35) >>> 0;
  return [a, b];
}

/** 规范化块的指纹（16 hex）。空块也有指纹（空串的指纹），空块靠位置区分。 */
export function blockHash(text: unknown): string {
  const [a, b] = fnvPair(canonicalBlockText(text));
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/**
 * 块的**摘要**（存进索引）：规范化文本的前 N 字。
 *
 * 用途：相似度配对时没有旧正文全文，只有摘要——摘要命中前缀即可判定「还是那块」。
 */
export const EXCERPT_MAX = 120;

export function blockExcerpt(text: unknown, max = EXCERPT_MAX): string {
  const s = canonicalBlockText(text).replace(/\n+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) : s;
}
