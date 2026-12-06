// PM 内核 M2 列表/引用：markdown 块 ↔ 真节点（bulletList/orderedList/listItem/blockquote/quoteLine）。
// 方案见 plan/2026-12-05-md-pm-list-m2.md。与 M1 rawBlock 的差别：结构进 PM（Delete/选区由原生接管），
// 字节保真改靠 attrs 存前缀原文（indent/marker/box/num/delim 与 qi/qs），序列化逐字拼回。
//
// 保真口径（与既有 live 行内块 parseRawLine 一致，见 git 历史 raw-block-view）：
//   - 列表前缀规范化为 `indent + marker + ' '`（多个空格压成一个，与旧行为相同）；
//   - todo 前缀 `- [x] ` 的 box 逐字保留（含大小写）；
//   - 续行/懒续行（缩进更深或更浅的非列表行）整行**逐字**挂进项段落（hardBreak 分隔）；
//   - 引用行 `qi>qs正文`：qi/qs 逐字保留，正文多空格不加工。
import { mdNode } from './schema.js';
import { parseInline, serializeInline } from './inline.js';
import type { Node as PMNode, Schema } from 'prosemirror-model';

/** 一条列表项行解析结果（字节口径：indent/marker/box 原文）。 */
interface ListLine {
  indent: string;
  marker: string;
  box: string;
  num: string | null;
  delim: string | null;
  body: string;
}

/** 与阅读态渲染器 ITEM_RE 同口径：`- `/`* `/`+ `（todo 先于普通），前缀压缩成单空格。 */
const BULLET_RE = /^([ \t]*)([-*+])[ \t]+(\[[ xX]\])?[ \t]*([\s\S]*)$/;
const ORDERED_RE = /^([ \t]*)(\d+)([.)])[ \t]+([\s\S]*)$/;

/** 解析一行列表项；不是列表行返回 null（调用方按续行处理）。 */
export function parseListLine(line: string): ListLine | null {
  let m = BULLET_RE.exec(line);
  if (m) {
    return {
      indent: m[1] ?? '',
      marker: m[2] ?? '-',
      box: m[3] ?? '',
      num: null,
      delim: null,
      body: m[4] ?? '',
    };
  }
  m = ORDERED_RE.exec(line);
  if (m) {
    return {
      indent: m[1] ?? '',
      marker: '',
      box: '',
      num: m[2] ?? '1',
      delim: m[3] ?? '.',
      body: m[4] ?? '',
    };
  }
  return null;
}

/** 一行引用行解析（qi/qs 逐字原文；非引用行 null）。 */
const QUOTE_RE = /^([ \t]*)(>)([ \t]?)(.*)$/;
export function parseQuoteLine(line: string): { qi: string; qs: string; body: string } | null {
  const m = QUOTE_RE.exec(line);
  if (!m) return null;
  return { qi: m[1] ?? '', qs: `>${m[3] ?? ''}`, body: m[4] ?? '' };
}

/** 解析期的项树（嵌套子列表挂 children）。 */
interface ItemTree {
  line: ListLine;
  /** 续行原文（整行，含原缩进）。 */
  cont: string[];
  children: ItemTree[];
}

function indentOf(line: string): number {
  return (/^[ \t]*/.exec(line)?.[0] ?? '').length;
}

/**
 * 把一层列表行解析成项树：同缩进的项归本层，更深缩进的连续行整块下钻（子列表 +
 * 其续行），更浅的非列表行按懒续行挂进当前项（CommonMark lazy continuation）。
 */
function parseLevel(lines: string[], baseIndent: number): ItemTree[] {
  const items: ItemTree[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const hit = parseListLine(line);
    if (hit && indentOf(line) === baseIndent) {
      items.push({ line: hit, cont: [], children: [] });
      i += 1;
      continue;
    }
    const cur = items[items.length - 1];
    if (!cur) {
      // 首行非列表项（防御：块首必是列表行）——造一个空壳项承载，序列化不丢字节
      items.push({
        line: { indent: '', marker: '-', box: '', num: null, delim: null, body: '' },
        cont: [line],
        children: [],
      });
      i += 1;
      continue;
    }
    if (hit && indentOf(line) > baseIndent) {
      // 更深的列表行：连同其后所有更深缩进行下钻成子列表（挂到当前项）
      const sub: string[] = [];
      while (i < lines.length && indentOf(lines[i] ?? '') > baseIndent) {
        sub.push(lines[i] ?? '');
        i += 1;
      }
      cur.children.push(...parseLevel(sub, indentOf(sub[0] ?? '')));
      continue;
    }
    // 更深的非列表行 = 当前项续行；更浅的非列表行 = 懒续行。都整行原文挂进段落。
    cur.cont.push(line);
    i += 1;
  }
  return items;
}

/** 项树 → listItem 节点（段落 inline：首行正文 + 续行 hardBreak 连接，逐行 parseInline）。 */
function treeToItem(tree: ItemTree, schema: Schema): PMNode {
  const { line } = tree;
  const inline: PMNode[] = [];
  const pushLine = (text: string, brk: boolean) => {
    if (brk) inline.push(mdNode(schema, 'hardBreak').createChecked());
    inline.push(...parseInline(text, schema));
  };
  pushLine(line.body, false);
  tree.cont.forEach((contLine) => pushLine(contLine, true));
  const para = mdNode(schema, 'paragraph').createChecked(null, inline);
  const kids: PMNode[] = [para];
  if (tree.children.length) kids.push(...subTreesToList(tree.children, schema));
  return mdNode(schema, 'listItem').createChecked(
    {
      indent: line.indent,
      marker: line.num ? '' : line.marker,
      box: line.box,
      num: line.num ? Number(line.num) : null,
      delim: line.num ? line.delim || '.' : '.',
    },
    kids,
  );
}

/** 子项树组 → 嵌套列表节点（按行序的 marker 类别选 bullet/ordered 外壳）。 */
function subTreesToList(trees: ItemTree[], schema: Schema): PMNode[] {
  const out: PMNode[] = [];
  let buf: ItemTree[] = [];
  const flush = () => {
    if (!buf.length) return;
    const ordered = buf.some((t) => t.line.num != null);
    const items = buf.map((t) => treeToItem(t, schema));
    out.push(ordered
      ? mdNode(schema, 'orderedList').createChecked({ id: null }, items)
      : mdNode(schema, 'bulletList').createChecked({ id: null }, items));
    buf = [];
  };
  trees.forEach((t, idx) => {
    const prev = trees[idx - 1];
    // 有序与无序交替就分段（各自外壳）；同类连续合并一段
    if (prev && (t.line.num != null) !== (prev.line.num != null)) flush();
    buf.push(t);
  });
  flush();
  return out;
}

/** 列表块 → 顶层列表节点（id 挂外壳）。混合有序/无序行时取首项类别定外壳。 */
export function listBlockToPmNode(block: string, schema: Schema, id: string): PMNode {
  const lines = block.split('\n');
  const first = parseListLine(lines[0] ?? '');
  const trees = parseLevel(lines, first ? indentOf(lines[0] ?? '') : 0);
  const items = trees.map((t) => treeToItem(t, schema));
  const ordered = first?.num != null;
  const type = ordered ? 'orderedList' : 'bulletList';
  return mdNode(schema, type).createChecked({ id }, items);
}

/** 顶层列表节点 → markdown 行（attrs 前缀逐字拼回；续行经 hardBreak 还原整行）。 */
export function pmListToMd(node: PMNode, schema: Schema): string {
  const lines: string[] = [];
  node.forEach((item) => {
    emitItem(item, schema, lines);
  });
  return lines.join('\n');
}

function emitItem(item: PMNode, schema: Schema, lines: string[]): void {
  const indent = String(item.attrs.indent ?? '');
  const box = String(item.attrs.box ?? '');
  const head = item.content.firstChild;
  const body = head ? serializeInline(head.content.content, schema) : '';
  const marker = item.attrs.num != null
    ? `${Number(item.attrs.num)}${String(item.attrs.delim ?? '.')}`
    : String(item.attrs.marker ?? '-');
  const segs = body.split('\n');
  const firstSeg = segs[0] ?? '';
  lines.push(indent + marker + ' ' + (box ? box + ' ' : '') + firstSeg);
  for (let i = 1; i < segs.length; i++) lines.push(segs[i] ?? '');
  item.forEach((child) => {
    if (child.type.name === 'bulletList' || child.type.name === 'orderedList') {
      child.forEach((sub) => emitItem(sub, schema, lines));
    }
  });
}

/** 引用块 → blockquote（每行一个 quoteLine；非引用行按懒续行挂上一行）。 */
export function quoteBlockToPmNode(block: string, schema: Schema, id: string): PMNode {
  const lines = block.split('\n');
  const kids: PMNode[] = [];
  lines.forEach((line) => {
    const hit = parseQuoteLine(line);
    if (hit || !kids.length) {
      const q = hit ?? { qi: '', qs: '> ', body: line };
      kids.push(mdNode(schema, 'quoteLine').createChecked(
        { qi: q.qi, qs: q.qs },
        parseInline(q.body, schema),
      ));
      return;
    }
    // 懒续行：无 `>` 前缀的行 → 上一行 hardBreak，逐字承载（序列化不补前缀）
    const prev = kids[kids.length - 1]!;
    const inline = [...prev.content.content, mdNode(schema, 'hardBreak').createChecked(), ...parseInline(line, schema)];
    kids[kids.length - 1] = prev.type.create(prev.attrs, inline);
  });
  return mdNode(schema, 'blockquote').createChecked({ id }, kids);
}

/** blockquote → markdown 行（`qi>qs正文`；懒续行整行直出）。 */
export function pmQuoteToMd(node: PMNode, schema: Schema): string {
  const lines: string[] = [];
  node.forEach((line) => {
    const qi = String(line.attrs.qi ?? '');
    const qs = String(line.attrs.qs ?? ' ');
    const segs = serializeInline(line.content.content, schema).split('\n');
    lines.push(qi + qs + (segs[0] ?? ''));
    for (let i = 1; i < segs.length; i++) lines.push(segs[i] ?? '');
  });
  return lines.join('\n');
}

/** turn/slash 出口：裸文本 parseInline 后装进列表/引用真节点（编辑器转变/斜杠共用）。 */
export function plainToListOrQuote(
  schema: Schema,
  id: string | null,
  plain: string,
  turnId: 'ul' | 'todo' | 'quote',
): PMNode {
  if (turnId === 'quote') {
    return mdNode(schema, 'blockquote').create({ id }, [
      mdNode(schema, 'quoteLine').create({ qi: '', qs: '> ' }, parseInline(plain, schema)),
    ]);
  }
  const itemAttrs = turnId === 'todo' ? { box: '[ ]' } : { marker: '-' };
  return mdNode(schema, 'bulletList').create({ id }, [
    mdNode(schema, 'listItem').create(itemAttrs, [mdNode(schema, 'paragraph').create(null, parseInline(plain, schema))]),
  ]);
}
