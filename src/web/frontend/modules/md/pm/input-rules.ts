// PM 键入输入规则：markdown 定界符 → 富文本 mark；行首语法 → 块结构（M2：列表/引用转真节点）。
// 口径必须与 inline.ts 的 parseInline 一致——输入态转出的 mark 结构与加载态解析
// 同构，serializeInline 才能写回同一份原语法，round-trip 逐字节不破。
import { InputRule, textblockTypeInputRule } from 'prosemirror-inputrules';
import type { MarkType, Node as PMNode, Schema } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import { parseListLine } from './list.js';
import { linkKind } from './inline.js';
import { mdMark, mdNode } from './schema.js';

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
 * 行首语法 → 真节点（M2）：键入 `- `/`1. `/`> ` 在**顶层段落**行首触发，整段包进
 * 列表/引用（正文 inline 原样切给首项/首行——Typora 行为：前缀转结构、正文不动）。
 * 光标落到结构内正文开头，用户可连续输入。块身份沿用段落 id。
 * 只在 depth===1 接管：列表项/引用行内键入这些前缀保持字面（避免非法嵌套 rawBlock）。
 */
function wrapRule(find: RegExp, kind: 'list' | 'quote'): InputRule {
  return new InputRule(find, (state, match, _start, _end, text) => {
    const { $from } = state.selection;
    if ($from.parent.type.name !== 'paragraph' || $from.depth !== 1) return null;
    // run() 的 state 尚未包含刚键入的 text（只在 match[0]/text 里）：块首→光标的既有
    // 文本 + text 必须整段等于 match[0]，正文段落才不会误伤（纯位置校验挡不住）。
    const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '￼');
    if (before + (text ?? '') !== match[0]) return null;
    const rest = $from.parent.content.cut($from.parentOffset);
    const para = mdNode(state.schema, 'paragraph').createChecked(null, rest);
    const id = $from.parent.attrs.id || null;
    let node: PMNode;
    if (kind === 'quote') {
      node = mdNode(state.schema, 'blockquote').createChecked(
        { id },
        [mdNode(state.schema, 'quoteLine').createChecked({ qi: '', qs: '> ' }, rest)],
      );
    } else {
      const hit = parseListLine(match[0]);
      if (!hit) return null;
      node = (hit.num != null
        ? mdNode(state.schema, 'orderedList')
        : mdNode(state.schema, 'bulletList')).createChecked(
        { id },
        [mdNode(state.schema, 'listItem').createChecked(
          {
            indent: '',
            marker: hit.num ? '' : hit.marker,
            box: hit.box,
            num: hit.num ? Number(hit.num) : null,
            delim: hit.num ? hit.delim || '.' : '.',
          },
          [para],
        )],
      );
    }
    const at = $from.before();
    const tr = state.tr.replaceWith(at, $from.after(), node);
    // caret 落到结构内正文开头：quote = quoteLine 内容首（quote 开 1 + 行开 1）；
    // list = 首项段落内容首（list 开 + item 开 + para 开）。
    tr.setSelection(TextSelection.near(tr.doc.resolve(kind === 'quote' ? at + 2 : at + 3)));
    return tr.scrollIntoView();
  });
}

/**
 * 空列表项行首键入 `[ ] `/`[x] ` → 待办项（box 落 listItem attrs，键入文本清掉）。
 * 与 wrapRule 分工：`- ` 先成列表项，项内再敲 `[ ] ` 变待办（Notion 口径）。
 */
function taskBoxRule(): InputRule {
  return new InputRule(/^\[[ xX]\][ \t]$/, (state, match, start, end, text) => {
    const { $from } = state.selection;
    if ($from.parent.type.name !== 'paragraph' || $from.depth !== 3) return null;
    const item = $from.node($from.depth - 1);
    if (item.type.name !== 'listItem' || item.attrs.box) return null;
    const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '￼');
    if (before + (text ?? '') !== match[0]) return null;
    if ($from.parentOffset !== $from.parent.content.size) return null;
    const raw = match[0].trim();
    const box = raw === '[x]' ? '[x]' : raw === '[X]' ? '[X]' : '[ ]';
    const tr = state.tr.delete(start, end);
    const itemPos = $from.before($from.depth - 1);
    tr.setNodeMarkup(itemPos, undefined, { ...item.attrs, box });
    tr.setSelection(TextSelection.create(tr.doc, itemPos + 3));
    return tr.scrollIntoView();
  });
}

/**
 * 代码块/公式/分隔线仍走 rawBlock 兜底（M2 未迁移）：整段（前缀+正文）转成对应
 * syntax 的 rawBlock，原文逐字保留。autoEdit 让 NodeView 转块后自动进源码编辑态。
 * 顺序约束：分隔线在列表后（`- ` 先按列表走）；heading 与 mark 规则随后，互不冲突。
 */
const BLOCK_MARKUP: ReadonlyArray<{ re: RegExp; syntax: 'codeblock' | 'math' | 'divider' }> = [
  { re: /^`{3}[^\s`]*$/, syntax: 'codeblock' },
  { re: /^\$\$\s*$/, syntax: 'math' },
  { re: /^(?:-{3,}|\*{3,}|_{3,})$/, syntax: 'divider' },
];

function blockRule(find: RegExp, syntax: string): InputRule {
  return new InputRule(find, (state, match, _start, _end, text) => {
    const { $from } = state.selection;
    if ($from.parent.type.name !== 'paragraph' || $from.depth !== 1) return null;
    // run() 的 state 尚未包含刚键入的 text（只在 match[0]/text 里）：块首→光标的既有
    // 文本 + text 必须整段等于 match[0]，正文段落才不会误伤（纯位置校验挡不住）。
    const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '￼');
    if (before + (text ?? '') !== match[0]) return null;
    // 整段转块：前缀 + 光标后残余正文一并逐字保留（Typora 行为：行首键入转块、正文不动）
    const rest = $from.parent.textBetween($from.parentOffset, $from.parent.content.size, '\n', '￼');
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
    wrapRule(/^(?:[-*+]|\d+[.)])[ \t]$/, 'list'),
    taskBoxRule(),
    wrapRule(/^>[ \t]$/, 'quote'),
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
