// PM 内核 schema：单一实时文档的节点/标记定义（任务链 #271→#274，方案见
// 《md 编辑器换内核：ProseMirror 迁移路线设计》；M2 列表/引用升级见
// plan/2026-12-05-md-pm-list-m2.md）。
//
// M1 范围（刻意最小）：
//   - block：paragraph / heading(1-6) / rawBlock（**兜底容器**，见下）
//   - inline：text / hardBreak（段落软换行，对应块内 `<br>` 口径）
//   - marks：strong(`**`) / em(`*`) / strike(`~~`) / code(反引号) / highlight(`==`)
//            / link{href,kind}（外链 / 附件 fileId / nxkv 内链，同 mark 不同 kind）
// M2（本次）：列表/引用升级为**真节点**（抄 BlockNote 的 ListItem 架构）——
//   bulletList / orderedList / listItem / blockquote / quoteLine，全部走 contentDOM，
//   Delete/Backspace/跨块划选由 PM 原生接管；前缀逐字保真靠 listItem/quoteLine 的
//   attrs（indent/marker/box/num/delim 与 qi/qs），序列化拼回原文行。
// 其余语法（代码块/表格/公式/脚注/双链/图片/分隔线）仍走 rawBlock 兜底：
//   原文逐字保存、逐字序列化——**从第一天起 round-trip 无损**。
//
// toDOM 有意复用阅读态渲染器的标签约定（b/em/del/code/mark/a），让现有
// .mdw-* 样式能大部分直接套上；pm.css 只补布局与兜底块观感。
import { Schema } from 'prosemirror-model';
import type { DOMOutputSpec, Node as PMNode } from 'prosemirror-model';

/** rawBlock 的 syntax 标签全集（M2 起列表/引用不再落 rawBlock，保留枚举防旧数据/复制残留）。 */
export type RawSyntax =
  | 'list'
  | 'quote'
  | 'codeblock'
  | 'table'
  | 'math'
  | 'image'
  | 'divider'
  | 'footnote'
  | 'linkref'
  | 'unknown';

const HEADING_LEVELS = [1, 2, 3, 4, 5, 6];

/**
 * 顶层块的 toDOM：挂 `data-block-id`（评论锚的跳转定位靠它 DOM 查询）。
 * id 缺省（理论上不出现——adapter 与 plugin 保证每个顶层块都有）就不挂属性。
 */
function blockDom(node: PMNode, tag: string): DOMOutputSpec {
  const attrs: Record<string, string> = {};
  const id = node.attrs?.id;
  if (id) attrs['data-block-id'] = String(id);
  return [tag, attrs, 0] as DOMOutputSpec;
}

/** rawBlock → 阅读态样式的过渡映射（pre 系代码观感）。 */
function rawToDOM(node: PMNode): DOMOutputSpec {
  const syntax = String(node.attrs.syntax ?? 'unknown');
  return ['pre', { 'data-raw': syntax, class: `mdw-raw mdw-raw-${syntax}` }, 0];
}

/** 列表外壳 ul/ol：挂块 id + 列表类（NodeView 存在时该 DOM 只作兜底/剪贴板）。 */
function listDom(node: PMNode, tag: 'ul' | 'ol'): DOMOutputSpec {
  const spec = blockDom(node, tag) as [string, Record<string, string>, number];
  spec[1] = { ...spec[1], class: 'mdw-pm-list' };
  return spec;
}

/** 叶子原子块（hr/img）：挂块 id，无内容洞。 */
function atomDom(node: PMNode, tag: string, attrs: Record<string, string>): DOMOutputSpec {
  const id = node.attrs?.id;
  return [tag, id ? { ...attrs, 'data-block-id': String(id) } : attrs] as DOMOutputSpec;
}

export function createMdSchema(): Schema {
  return new Schema({
    nodes: {
      doc: { content: 'block+' },
      paragraph: {
        group: 'block',
        content: 'inline*',
        // id：块身份（16 hex，评论锚定位用）。由 adapter（parse）与 blockIds plugin
        // （编辑期新建块）负责赋值；parseDOM 刻意**不读** data-block-id——
        // 自复制粘贴出来的块应拿新身份，不是同一块。
        attrs: { id: { default: null } },
        parseDOM: [{ tag: 'p' }],
        toDOM: (node) => blockDom(node, 'p'),
      },
      heading: {
        group: 'block',
        content: 'inline*',
        defining: true,
        attrs: { level: { default: 1 }, id: { default: null } },
        parseDOM: HEADING_LEVELS.map((level) => ({
          tag: `h${level}`,
          getAttrs: () => ({ level }),
        })),
        toDOM: (node) => blockDom(node, `h${node.attrs.level as number}`),
      },
      // 兜底块：原文逐字保真（code:true 让视图按 pre 语义保留空白与换行）。
      // M3 起行首语法规则全部转真节点，rawBlock 只承载 footnote/linkref/未知/畸形变体。
      rawBlock: {
        group: 'block',
        content: 'text*',
        code: true,
        defining: true,
        attrs: { syntax: { default: 'unknown' }, id: { default: null } },
        parseDOM: [
          {
            tag: 'pre[data-raw]',
            getAttrs: (el) => ({ syntax: (el as HTMLElement).getAttribute('data-raw') || 'unknown' }),
          },
        ],
        toDOM: (node) => {
          const spec = rawToDOM(node) as [string, Record<string, string>, number];
          const id = node.attrs?.id;
          if (id) spec[1] = { ...spec[1], 'data-block-id': String(id) };
          return spec;
        },
      },
      // ── M2 列表/引用真节点（抄 BlockNote ListItem 架构；字节保真靠 attrs 存前缀原文）──
      // 顶层列表节点带块 id（一个 markdown 列表块 = 一个顶层节点），嵌套复用同一类型、id 留空。
      bulletList: {
        group: 'block',
        content: 'listItem+',
        defining: true,
        attrs: { id: { default: null } },
        toDOM: (node) => listDom(node, 'ul'),
      },
      orderedList: {
        group: 'block',
        content: 'listItem+',
        defining: true,
        attrs: { id: { default: null } },
        toDOM: (node) => listDom(node, 'ol'),
      },
      // 前缀原文：indent（行首空白）/ marker（-、*、+）/ box（[ ]、[x]、[X]）/ num+delim（有序）。
      // 全是序列化原料，渲染标记符由 NodeView 按它们现画（列表语义命令由 prosemirror-schema-list 接管）。
      listItem: {
        content: 'paragraph (bulletList|orderedList)*',
        defining: true,
        attrs: {
          indent: { default: '' },
          marker: { default: '-' },
          box: { default: '' },
          num: { default: null },
          delim: { default: '.' },
        },
        toDOM: () => ['li', 0] as DOMOutputSpec,
      },
      blockquote: {
        group: 'block',
        content: 'quoteLine+',
        defining: true,
        attrs: { id: { default: null } },
        toDOM: (node) => blockDom(node, 'blockquote'),
      },
      // 引用行：qi=行首缩进原文、qs=`>` 后分隔原文——逐字拼回 `qi>qs正文`，round-trip 零漂移。
      quoteLine: {
        content: 'inline*',
        defining: true,
        attrs: { qi: { default: '' }, qs: { default: ' ' } },
        toDOM: () => ['div', { class: 'mdw-quote-line' }, 0] as DOMOutputSpec,
      },
      // ── M3 原子块（镜像 BlockNote blocks/<Type>；字节保真靠 attrs 存原文）──
      // 分隔线：BlockNote blocks/Divider——hr 叶子，markup 存整行原文（---/***/___ 变体）。
      divider: {
        group: 'block',
        atom: true,
        defining: true,
        attrs: { id: { default: null }, markup: { default: '---' } },
        toDOM: (node) => atomDom(node, 'hr', { 'data-markup': String(node.attrs.markup ?? '---') }),
      },
      // 图片：BlockNote blocks/Image——content "none" 叶子；alt/url/tail 从整行语法捕获。
      image: {
        group: 'block',
        atom: true,
        defining: true,
        attrs: { id: { default: null }, alt: { default: '' }, url: { default: '' }, tail: { default: '' } },
        toDOM: (node) => atomDom(node, 'img', { alt: String(node.attrs.alt ?? ''), 'data-url': String(node.attrs.url ?? '') }),
      },
      // 代码块：BlockNote blocks/Code——content "plain"（code:true 可编辑），
      // fenceOpen/fenceClose 存围栏行原文（含 info string），bodyLines 钉空正文行数。
      codeBlock: {
        group: 'block',
        content: 'text*',
        code: true,
        defining: true,
        attrs: {
          id: { default: null },
          fenceOpen: { default: '```' },
          fenceClose: { default: '' },
          bodyLines: { default: 0 },
        },
        toDOM: (node) => blockDom(node, 'pre'),
      },
      // 数学块：BlockNote math-block 的 mathBlock——content "plain"，open/close 存定界行原文。
      mathBlock: {
        group: 'block',
        content: 'text*',
        code: true,
        defining: true,
        attrs: { id: { default: null }, open: { default: '$$' }, close: { default: '' }, bodyLines: { default: 0 } },
        toDOM: (node) => blockDom(node, 'pre'),
      },
      text: { group: 'inline' },
      hardBreak: {
        group: 'inline',
        inline: true,
        selectable: false,
        parseDOM: [{ tag: 'br' }],
        toDOM: () => ['br'] as DOMOutputSpec,
      },
    },
    marks: {
      // 渲染器口径：`**x**` → `<b>`（md-render inline 主链）
      strong: {
        parseDOM: [{ tag: 'strong' }, { tag: 'b' }],
        toDOM: () => ['b', 0] as DOMOutputSpec,
      },
      em: {
        parseDOM: [{ tag: 'em' }, { tag: 'i' }],
        toDOM: () => ['em', 0] as DOMOutputSpec,
      },
      strike: {
        parseDOM: [{ tag: 's' }, { tag: 'del' }],
        toDOM: () => ['del', 0] as DOMOutputSpec,
      },
      code: {
        parseDOM: [{ tag: 'code' }],
        toDOM: () => ['code', 0] as DOMOutputSpec,
      },
      highlight: {
        parseDOM: [{ tag: 'mark' }],
        toDOM: () => ['mark', 0] as DOMOutputSpec,
      },
      // kind：ext（http 外链）/ attach（32hex fileId 附件）/ nxkv（内部资源）。
      // 序列化时三种都还原成 `[text](href)`，与行内渲染器的三类替换一一对应。
      link: {
        inclusive: false,
        attrs: { href: {}, kind: { default: 'ext' } },
        parseDOM: [
          {
            tag: 'a[href]',
            getAttrs: (el) => {
              const a = el as HTMLAnchorElement;
              const href = a.getAttribute('href') || '';
              const kind = a.dataset.kind === 'attach' || a.dataset.kind === 'nxkv' ? a.dataset.kind : 'ext';
              return { href, kind };
            },
          },
        ],
        toDOM: (node) => [
          'a',
          { href: node.attrs.href as string, 'data-kind': node.attrs.kind as string, target: '_blank', rel: 'noopener noreferrer' },
          0,
        ] as DOMOutputSpec,
      },
    },
  });
}

/** 模块级共享 schema（无状态、纯定义；多实例编辑器共用一份）。 */
export const mdSchema: Schema = createMdSchema();

/**
 * schema 按 string 索引的节点/标记在 strict 下全部 possibly-undefined——
 * 统一走这里取（缺失即抛，属于 schema 定义错误而非运行态分支）。
 */
export function mdNode(schema: Schema, name: string): NonNullable<Schema['nodes'][string]> {
  const node = schema.nodes[name];
  if (!node) throw new Error(`md/pm schema 缺节点：${name}`);
  return node;
}

export function mdMark(schema: Schema, name: string): NonNullable<Schema['marks'][string]> {
  const mark = schema.marks[name];
  if (!mark) throw new Error(`md/pm schema 缺标记：${name}`);
  return mark;
}
