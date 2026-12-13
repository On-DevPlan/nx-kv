// GitHub 风格提示框（Alert）在编辑画布的支持：`> [!NOTE] …` 五类（NOTE/TIP/IMPORTANT/WARNING/CAUTION）。
// 结构不动——文档里仍是普通 blockquote、标记就是纯文本：装饰只给观感（卡片 + 标记徽章 + 标题强调），
// 删改标记文字实时生效，序列化天然往返；插入入口在斜杠菜单。
// 序列化有个坑：mdast-util-to-markdown 会把段落里的 `[` 转义成 `\[`（读回解析后仍是 [!NOTE]，
// 面板内观感无损），但 agent 写的原始标记会被变形——emit 与回声比对统一过 fixCalloutMarkerEscape。
import { Plugin, PluginKey } from '@milkdown/prose/state';
import { Decoration, DecorationSet } from '@milkdown/prose/view';
import type { Node as PmNode } from '@milkdown/prose/model';
import type { Ctx } from '@milkdown/kit/ctx';
import { commandsCtx, editorViewCtx } from '@milkdown/kit/core';
import type { BlockEditFeatureConfig } from '@milkdown/crepe/feature/block-edit';
import { blockquoteSchema, clearTextInCurrentBlockCommand, wrapInBlockTypeCommand } from '@milkdown/kit/preset/commonmark';
import { $prose } from '@milkdown/kit/utils';

/** 首行标记 `[!TYPE]`（类型口径同静态渲染器 node/blockquote.ts：任意 [A-Za-z][\w-]*，五类之外落基础色） */
const MARKER_RE = /^\[!([A-Za-z][\w-]*)\]/;

// ── 装饰定位（纯函数，可单测）──

export type CalloutDeco =
  | { kind: 'node'; from: number; to: number; cls: string }
  | { kind: 'inline'; from: number; to: number; cls: string };

/** 段落行内拼接文本（text + hardbreak 折成 \n），带每段的绝对位置 */
interface Seg { pos: number; text: string }

function collectInline(node: PmNode, base: number, segs: Seg[]): void {
  node.forEach((child, _o, off) => {
    if (child.isText) segs.push({ pos: base + off, text: child.text ?? '' });
    else if (child.type.name === 'hardbreak') segs.push({ pos: base + off, text: '\n' });
  });
}

/** 拼接串下标 → 文档绝对位置（段间边界归前段末尾） */
function absPos(segs: Seg[], idx: number): number {
  for (const s of segs) {
    if (idx <= s.text.length) return s.pos + idx;
    idx -= s.text.length;
  }
  const last = segs[segs.length - 1];
  return last ? last.pos + last.text.length : 0;
}

/** 整棵 doc 里的提示框装饰清单；blockquote 的首个文本块以 `[!TYPE]` 开头才算（同静态口径） */
export function calloutDecosOf(doc: PmNode): CalloutDeco[] {
  const out: CalloutDeco[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'blockquote') return;
    const first = node.firstChild;
    if (!first?.isTextblock) return;
    const segs: Seg[] = [];
    collectInline(first, pos + 2, segs);
    const full = segs.map((s) => s.text).join('');
    const m = MARKER_RE.exec(full);
    if (!m || !segs.length) return;
    const type = m[1]!.toLowerCase();
    const tokenEnd = m[0].length;
    out.push({ kind: 'node', from: pos, to: pos + node.nodeSize, cls: `nx-callout nx-callout-${type}` });
    out.push({ kind: 'inline', from: segs[0]!.pos, to: absPos(segs, tokenEnd), cls: 'nx-callout-badge' });
    const nl = full.indexOf('\n');
    const lineEnd = nl === -1 ? full.length : nl;
    const after = full.slice(tokenEnd, lineEnd);
    const tFrom = tokenEnd + (after.length - after.replace(/^[ \t]+/, '').length);
    if (lineEnd > tFrom) {
      out.push({ kind: 'inline', from: absPos(segs, tFrom), to: absPos(segs, lineEnd), cls: 'nx-callout-title' });
    }
  });
  return out;
}

export const calloutKey = new PluginKey<DecorationSet>('nxkv-crepe-callout');

function buildDeco(doc: PmNode): DecorationSet {
  return DecorationSet.create(
    doc,
    calloutDecosOf(doc).map((d) =>
      d.kind === 'node' ? Decoration.node(d.from, d.to, { class: d.cls }) : Decoration.inline(d.from, d.to, { class: d.cls }),
    ),
  );
}

export const calloutPlugin = $prose(() => new Plugin({
  key: calloutKey,
  state: {
    init: (_, state) => buildDeco(state.doc),
    apply: (tr, prev) => (tr.docChanged ? buildDeco(tr.doc) : prev),
  },
  props: { decorations: (state) => calloutKey.getState(state) },
}));

// ── 斜杠菜单：插入入口 ──

const CALLOUT_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`;

const CALLOUT_MENU_ITEMS: Array<{ type: string; label: string }> = [
  { type: 'NOTE', label: '提示 NOTE' },
  { type: 'TIP', label: '技巧 TIP' },
  { type: 'IMPORTANT', label: '重要 IMPORTANT' },
  { type: 'WARNING', label: '警告 WARNING' },
  { type: 'CAUTION', label: '危险 CAUTION' },
];

/** 当前光标所在 blockquote 的深度（不在引用块里为 0） */
function blockquoteDepth(view: { state: { selection: { $from: { depth: number; node: (d: number) => PmNode } } } }): number {
  const { $from } = view.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === 'blockquote') return d;
  }
  return 0;
}

/** 在当前块插入 `[!TYPE] ` 标记：不在引用块先清块并入引用（同 crepe 原生 quote 项）；
 *  已在引用块不嵌套，只在首段补标记，首段已有 `[!` 开头标记则不动。 */
export function insertCallout(ctx: Ctx, type: string): void {
  const commands = ctx.get(commandsCtx);
  const view = ctx.get(editorViewCtx);
  if (!blockquoteDepth(view)) {
    commands.call(clearTextInCurrentBlockCommand.key);
    commands.call(wrapInBlockTypeCommand.key, { nodeType: blockquoteSchema.type(ctx) });
  }
  const d = blockquoteDepth(view);
  if (!d) return;
  const { state } = view;
  const $from = state.selection.$from;
  const bqPos = $from.before(d);
  const first = $from.node(d).firstChild;
  if (!first?.isTextblock || /^\[!/.test(first.textContent)) return;
  view.dispatch(state.tr.insertText(`[!${type}] `, bqPos + 2));
}

type MenuBuilder = Parameters<NonNullable<BlockEditFeatureConfig['buildMenu']>>[0];

/** crepe 斜杠菜单追加「提示框」分组（buildMenu 在默认分组之后调用，见 crepe getGroups） */
export function addCalloutMenu(builder: MenuBuilder): void {
  const group = builder.addGroup('nxkv-callout', '提示框');
  for (const { type, label } of CALLOUT_MENU_ITEMS) {
    group.addItem(`callout-${type.toLowerCase()}`, {
      label,
      icon: CALLOUT_ICON,
      onRun: (ctx) => insertCallout(ctx, type),
    });
  }
}

// ── 序列化标记还原 ──

const FENCE_RE = /^\s{0,3}(?:```|~~~)/;
/** 引用块行首被转义的标记：`> \[!TYPE]`（序列化只转义段落里的 `[`，`>` 前缀原样保留） */
const ESCAPED_MARKER_RE = /^((?:>\s*)+)\\\[!([A-Za-z][\w-]*)\]/;

/** 把 `> \[!TYPE]` 还原成 `> [!TYPE]`：标记必须是引用块行首才算（与解析口径一致），
 *  代码围栏内不碰，其余 `\[` 转义不动。 */
export function fixCalloutMarkerEscape(src: string): string {
  let fence = false;
  return src.split('\n').map((line) => {
    if (FENCE_RE.test(line)) fence = !fence;
    if (fence) return line;
    return line.replace(ESCAPED_MARKER_RE, (_m, gt: string, t: string) => `${gt}[!${t}]`);
  }).join('\n');
}
