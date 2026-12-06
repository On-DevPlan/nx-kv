// PM 内核 M1 适配层：块数组（md-blocks 的 split/join 空间）↔ PM 文档的**唯一进出通道**。
// parse：liveBodyBlocks 产出的块数组 → doc(block+)；serialize：doc → 块数组（joinMdBlocks 回正文）。
//
// M1 映射：空块 → 空 paragraph（join 时 ZWSP 回编码）；标题块 #{1..6} → heading 节点
// （块切分保证标题独占块，防御性处理多行）；段落块 → paragraph + hardBreak（块内软换行
// = 行间 `<br>` 口径）；其余语法块 → rawBlock{syntax} 兜底，原文逐字保真（M2 起逐语法升级）。
// 序列化红线：除 paragraph 出口的「行首 # 转义」外零加工——兜底块字节原样，
// 段落经 inline 层的最小转义保证重解析稳定（见 inline.ts roundTripStable）。
//
// P2 起本通道同时承载**块身份**：parse 时把持久索引（savedIndex，来自服务端
// body_blocks）经 reconcile 挂回节点；serialize 时把节点上的 id 连同指纹/摘要
// 一起吐出（index）——评论锚的定位依据就在这一层与正文同生同灭。
import { blockExcerpt, blockHash, newBlockId, reconcileBlocks } from '../../../../../shared/blocks/index.js';
import type { BlockIndexRow } from '../../../../../shared/blocks/index.js';
import type { Node as PMNode, Schema } from 'prosemirror-model';
import { parseInline, serializeInline } from './inline.js';
import { listBlockToPmNode, pmListToMd, quoteBlockToPmNode, pmQuoteToMd } from './list.js';
import { BLOCK_SPECS, findBlockSpec } from './blocks/registry.js';
import { mdNode, mdSchema, type RawSyntax } from './schema.js';

/**
 * 兜底块的 syntax 分类（仅作样式钩子；分类错误不影响保真——序列化永远按原文走）。
 * 首行形态判定，与 model/ 各块规则的识别口径对齐。
 * M2：list/quote 走真节点；M3：divider/codeBlock/mathBlock/image 走 blocks/ 注册表
 * （形态完整的块），残留的 footnote/linkref/未知/畸形变体落 rawBlock 逐字保真。
 */
function rawSyntaxOf(block: string): RawSyntax {
  const first = block.split('\n')[0] ?? '';
  const t = first.trimStart();
  if (/^\$\$/.test(t)) return 'math';
  if (t.startsWith('```')) return 'codeblock';
  if (t.startsWith('>')) return 'quote';
  // 列表：整段交替锚定（无锚定的 `\d+[.)]\s` 会把「见 1. 说明」误判成列表）
  if (/^(?:[-*+]|\d+[.)])\s/.test(t)) return 'list';
  if (/^\[\^/.test(t)) return 'footnote';
  if (t.startsWith('![')) return 'image';
  if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) return 'divider';
  // 表格：首行含 | 且第二行是分隔行（tableSyntax 同款判定）
  const second = block.split('\n')[1] ?? '';
  if (first.includes('|') && /^\s*\|?\s*:?-{1,}:?/.test(second)) return 'table';
  return 'unknown';
}

/** 单块 → PM 顶层节点（标题块的后续行随标题内容字面承载，往返逐字节）。 */
function blockToPmNodes(block: string, schema: Schema, id: string): PMNode[] {
  if (!block) return [mdNode(schema, 'paragraph').create({ id })];
  const hashes = /^#{1,6}(?=\s)/.exec(block)?.[0];
  if (hashes) {
    // splitMdBlocks 保证标题独占块；后续行（理论不存在）作为字面文本留在标题内，
    // 序列化原样还原——不拆第二节点，保 round-trip 逐字节。
    const level = Math.min(6, Math.max(1, hashes.length));
    const rest = block.slice(hashes.length).replace(/^[ \t]+/, '');
    const content = parseInline(rest, schema);
    if (content.length) return [mdNode(schema, 'heading').createChecked({ level, id }, content)];
    return [mdNode(schema, 'heading').createChecked({ level, id })];
  }
  const syntax = rawSyntaxOf(block);
  if (syntax === 'list') return [listBlockToPmNode(block, schema, id)];
  if (syntax === 'quote') return [quoteBlockToPmNode(block, schema, id)];
  const spec = findBlockSpec(block);
  if (spec) return [spec.parse(block, schema, id)];
  if (syntax !== 'unknown') {
    return [mdNode(schema, 'rawBlock').createChecked({ syntax, id }, schema.text(block))];
  }
  // 段落：逐行 inline 解析，行间 hardBreak（块内软换行 = `<br>` 口径）
  const lines = block.split('\n');
  const inline: PMNode[] = [];
  lines.forEach((line, idx) => {
    if (idx > 0) inline.push(mdNode(schema, 'hardBreak').createChecked());
    inline.push(...parseInline(line, schema));
  });
  return [mdNode(schema, 'paragraph').createChecked({ id }, inline)];
}

/**
 * 块数组 → PM 文档（空数组给一个空段落，保证 doc 至少一个块）。
 *
 * `savedIndex`（服务端 body_blocks 的现行行）给定时，块 ID 经 reconcile 挂回
 * 节点——内容没变的块沿用旧 ID，新块发新 ID；不给则全部发新 ID（会话内自洽）。
 */
export function blocksToPmDoc(
  blocks: readonly string[],
  schema: Schema = mdSchema,
  savedIndex?: readonly BlockIndexRow[],
): PMNode {
  const ids = reconcileBlocks(savedIndex ?? [], blocks.map((b) => String(b ?? ''))).map((r) => r.blockId);
  const nodes: PMNode[] = [];
  blocks.forEach((block, i) => nodes.push(...blockToPmNodes(String(block ?? ''), schema, ids[i] ?? newBlockId())));
  if (!nodes.length) nodes.push(mdNode(schema, 'paragraph').create({ id: newBlockId() }));
  return mdNode(schema, 'doc').createChecked(null, nodes);
}

/** PM 顶层块节点 → markdown 文本（行首 # 转义在此出口统一处理）。 */
function pmBlockToMd(node: PMNode, schema: Schema): string {
  if (node.type.name === 'heading') {
    const level = Math.min(6, Math.max(1, Number(node.attrs.level) || 1));
    const inline = node.content ? node.content.content : [];
    return `${'#'.repeat(level)} ${serializeInline(inline, schema)}`;
  }
  if (node.type.name === 'bulletList' || node.type.name === 'orderedList') {
    return pmListToMd(node, schema); // M2 真节点：attrs 前缀逐字拼回
  }
  if (node.type.name === 'blockquote') {
    return pmQuoteToMd(node, schema);
  }
  const spec = BLOCK_SPECS.find((s) => s.type === node.type.name);
  if (spec) return spec.serialize(node, schema); // M3 原子块：attrs 原文逐字拼回
  if (node.type.name === 'rawBlock') {
    return node.textContent; // 兜底块：字节原样，零加工
  }
  // paragraph（及其他未知顶层块的兜底）：逐行保护行首 #
  const inline = node.content ? node.content.content : [];
  const text = serializeInline(inline, schema);
  return text
    .split('\n')
    .map((line) => (line.startsWith('#') ? `\\${line}` : line))
    .join('\n');
}

/**
 * PM 文档 → 块数组 + 块索引（调用方 joinMdBlocks(blocks) 回正文；空文档给 ['']）。
 *
 * 索引行的 hash/摘要按**序列化后的块文本**算——与服务端对 liveBodyBlocks 分段
 * 的 hash 同口径（同一份 shared/blocks），锚的 O(1) 命中才成立。
 */
export function pmDocToBlocks(doc: PMNode, schema: Schema = mdSchema): { blocks: string[]; index: BlockIndexRow[] } {
  const blocks: string[] = [];
  const index: BlockIndexRow[] = [];
  doc.forEach((node) => {
    const text = pmBlockToMd(node, schema);
    index.push({
      seq: blocks.length,
      blockId: String(node.attrs?.id || newBlockId()),
      hash: blockHash(text),
      excerpt: blockExcerpt(text),
    });
    blocks.push(text);
  });
  return blocks.length ? { blocks, index } : { blocks: [''], index: [] };
}

/**
 * 顶层块的**纯文本空间**（P3 评论锚的 range/quote 口径）：text 节点按字数、
 * hardBreak 记 1 个换行；M2 起块内可嵌套（列表项/引用行），按**文档序**展开——
 * textblock 之间记 1 个换行。与序列化不同（序列化会加前缀/转义符）——锚的偏移只在
 * 纯文本空间里解释，构建（selectionAnchor）与解析（resolveAnchor）同口径即可。
 *
 * @param node       顶层块节点
 * @param blockStart 该块在 doc 里的起始 pos（forEach 的 offset）
 */
export function blockPlainText(
  node: PMNode,
  blockStart: number,
): { text: string; offsetOf: (pmPos: number) => number } {
  const marks: Array<{ pos: number; off: number }> = [];
  let text = '';
  let atLineStart = true;
  const walk = (n: PMNode, contentStart: number): void => {
    if (n.isTextblock) {
      if (!atLineStart) text += '\n';
      atLineStart = true;
      n.forEach((child, childOff) => {
        marks.push({ pos: contentStart + childOff, off: text.length });
        text += child.type.name === 'hardBreak' ? '\n' : (child.text ?? '');
        atLineStart = false;
      });
      return;
    }
    n.forEach((child, childOff) => walk(child, contentStart + childOff + 1));
  };
  walk(node, blockStart + 1);
  const offsetOf = (pmPos: number): number => {
    let off = 0;
    for (const m of marks) {
      if (pmPos >= m.pos) off = m.off + (pmPos - m.pos);
      else break;
    }
    return Math.max(0, Math.min(off, text.length));
  };
  return { text, offsetOf };
}
