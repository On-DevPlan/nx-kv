// PM 键入输入规则：markdown 定界符 → 富文本 mark（M1 原本只做了标题）。
// 口径必须与 inline.ts 的 parseInline 一致——输入态转出的 mark 结构与加载态解析
// 同构，serializeInline 才能写回同一份原语法，round-trip 逐字节不破。
import { InputRule, textblockTypeInputRule } from 'prosemirror-inputrules';
import type { MarkType, Schema } from 'prosemirror-model';
import { linkKind } from './inline.js';
import { mdMark, mdNode, type RawSyntax } from './schema.js';

/**
 * prosemirror-inputrules@1.7 未导出 markInputRule，自建。
 * 整段 [start,end] 替换成正文+mark，不用捕获组定位（避开 a*a* 的前缀歧义）。
 */
function markRule(
  find: RegExp,
  markType: MarkType,
  getAttrs?: (m: RegExpMatchArray) => Record<string, unknown> | undefined,
): InputRule {
  return new InputRule(find, (state, match, start, end) => {
    const inner = match[1];
    if (!inner) return null;
    const tr = state.tr;
    tr.delete(start, end);
    tr.insertText(inner, start);
    tr.addMark(start, start + inner.length, markType.create(getAttrs?.(match)));
    tr.removeStoredMark(markType);
    return tr;
  });
}

/** link 专用：目标非三类时返回 null，让规则不触发、保持字面。 */
function linkRule(markType: MarkType): InputRule {
  return new InputRule(/\[([^\]]+)\]\(([^)]+)\)$/, (state, match, start, end) => {
    const text = match[1];
    const href = match[2];
    if (!text || !href) return null;
    const kind = linkKind(href);
    if (!kind) return null;
    const tr = state.tr;
    tr.delete(start, end);
    tr.insertText(text, start);
    tr.addMark(start, start + text.length, markType.create({ href, kind }));
    tr.removeStoredMark(markType);
    return tr;
  });
}

/**
 * 行首语法 → rawBlock 块级输入规则：键入 `- ` / `1. ` / `> ` / ``` ``` ``` / `$$ ` / `--- `
 * 在段落行首触发，整段（前缀+正文）转成对应 syntax 的 rawBlock（原文逐字保留，serialize 走
 * textContent 直通——round-trip 零漂移）。autoEdit 让 NodeView 转块后自动进入源码编辑态、
 * 光标落在前缀之后，用户可连续输入列表/引用内容。
 * 顺序约束：分隔线在列表后（`- ` 先按列表走）；heading 与 mark 规则随后，互不冲突。
 */
const BLOCK_MARKUP: ReadonlyArray<{ re: RegExp; syntax: RawSyntax }> = [
  { re: /^(?:[-*+]|\d+[.)])\s$/, syntax: 'list' },
  { re: /^>\s$/, syntax: 'quote' },
  { re: /^`{3}[^\s`]*$/, syntax: 'codeblock' },
  { re: /^\$\$\s*$/, syntax: 'math' },
  { re: /^(?:-{3,}|\*{3,}|_{3,})$/, syntax: 'divider' },
];

function blockRule(find: RegExp, syntax: RawSyntax): InputRule {
  return new InputRule(find, (state, match, _start, _end, text) => {
    const { $from } = state.selection;
    if ($from.parent.type.name !== 'paragraph') return null;
    // run() 的 state 尚未包含刚键入的 text（只在 match[0]/text 里）：块首→光标的既有
    // 文本 + text 必须整段等于 match[0]，正文段落才不会误伤（纯位置校验挡不住）。
    const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\ufffc');
    if (before + (text ?? '') !== match[0]) return null;
    // 整段转块：前缀 + 光标后残余正文一并逐字保留（Typora 行为：行首键入转块、正文不动）
    const rest = $from.parent.textBetween($from.parentOffset, $from.parent.content.size, '\n', '\ufffc');
    const node = mdNode(state.schema, 'rawBlock').createChecked(
      { syntax, id: $from.parent.attrs.id || null, autoEdit: true },
      state.schema.text(match[0] + rest),
    );
    return state.tr.replaceWith($from.before(), $from.after(), node);
  });
}

/** 标题规则在前；strong 必须在 em 前，避免 `**x**` 被 em 抢先匹配。 */
export function buildMdInputRules(schema: Schema): InputRule[] {
  return [
    ...BLOCK_MARKUP.map((m) => blockRule(m.re, m.syntax)),
    textblockTypeInputRule(/\s*^(#{1,6})\s$/, mdNode(schema, 'heading'), (m) => ({ level: (m[1] || '#').length })),
    markRule(/\*\*([^*]+)\*\*$/, mdMark(schema, 'strong')),
    markRule(/(?<!\*)\*([^*]+)\*(?!\*)$/, mdMark(schema, 'em')),
    markRule(/~~([^~]+)~~$/, mdMark(schema, 'strike')),
    markRule(/`([^`]+)`$/, mdMark(schema, 'code')),
    markRule(/==([^=]+)==$/, mdMark(schema, 'highlight')),
    linkRule(mdMark(schema, 'link')),
  ];
}
