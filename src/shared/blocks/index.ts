// 块身份与锚（blocks）：同构纯层的对外出口。
//
// 组成：
//   segment.ts   正文 ↔ 块数组（分段规则，前后端同源）
//   hash.ts      块内容指纹（16 hex）
//   id.ts        块 ID 发号（16 hex）
//   reconcile.ts 索引重锚（ID 跟内容走）
//   anchor.ts    评论锚的构造与解析（三级降级）
//
// 用它的地方：前端编辑器（PM adapter）、服务端写路径（docs / localtask）。
// 零依赖、零 I/O、纯函数——同构层不许碰 node:* 与第三方包。
export {
  EMPTY_BLOCK,
  stripPhantomEmptyLines,
  isEmptyBlock,
  normalizeBlockText,
  stripTitleHeading,
  splitMdBlocks,
  joinMdBlocks,
  liveBodyBlocks,
} from './segment.js';
export { canonicalBlockText, blockHash, blockExcerpt } from './hash.js';
export { newBlockId } from './id.js';
export { reconcileBlocks } from './reconcile.js';
export type { BlockIndexRow, ReconcileOptions } from './reconcile.js';
export { resolveAnchor, makeAnchor } from './anchor.js';
export type { AnchorState, BlockAnchor, ResolvedAnchor } from './anchor.js';
