// PM 行内输入规则测试：键入定界符 → mark 结构，且与加载态 parseInline 同构
// （转换结果经 serializeInline 必须写回原语法——round-trip 逐字节不破的保证）。
// 块级规则（0-4）：行首语法 → rawBlock，前缀原文逐字保留。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, TextSelection } from 'prosemirror-state';
import { buildMdInputRules } from '../../src/web/frontend/modules/md/pm/input-rules.js';
import { parseInline, serializeInline } from '../../src/web/frontend/modules/md/pm/inline.js';
import { mdSchema } from '../../src/web/frontend/modules/md/pm/schema.js';

const rules = buildMdInputRules(mdSchema);

/**
 * 规则序号：0=list 1=quote 2=codeblock 3=math 4=divider 5=heading
 * 6=strong 7=em 8=strike 9=code 10=highlight 11=link。
 */
const rule = (n) => rules[n];

/** 模拟键入：把整段语法串作为刚输入的文本喂给规则 handler，返回新 paragraph 节点。 */
function fired(src, r) {
  const text = mdSchema.text(src);
  const para = mdSchema.node('paragraph', { id: 'test' }, [text]);
  const doc = mdSchema.node('doc', null, [para]);
  // 光标置于键入末尾——块级规则校验「整段就是刚输入的前缀」依赖此态
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1 + src.length) });
  const match = src.match(r.match);
  if (!match) return null;
  const tr = r.handler(state, match, 1, 1 + src.length);
  if (!tr) return null;
  return state.apply(tr).doc.firstChild;
}

const marksOf = (node) => [...node.content.content].flatMap((n) => n.marks.map((m) => m.type.name));

// 六个 mark 类型：语法串 → 规则序号 → 期望 mark 名 → 期望正文
const CASES = [
  ['**粗体**', 6, 'strong', '粗体'],
  ['*斜体*', 7, 'em', '斜体'],
  ['~~删除~~', 8, 'strike', '删除'],
  ['`代码`', 9, 'code', '代码'],
  ['==高亮==', 10, 'highlight', '高亮'],
  ['[外链](https://example.com/x)', 11, 'link', '外链'],
  ['[附件](3f2a1b2c3d4e5f60718293a4b5c6d7e8)', 11, 'link', '附件'],
  ['[任务](nxkv://task/12)', 11, 'link', '任务'],
];

test('六类 mark 键入即转换，结构与加载态 parseInline 同构', () => {
  for (const [src, n, mark, body] of CASES) {
    const p = fired(src, rule(n));
    assert.ok(p, `规则应触发：${src}`);
    assert.equal(p.textContent, body, `定界符应剥离：${src}`);
    assert.ok(marksOf(p).includes(mark), `应带 ${mark} mark：${src}`);
    // 转换结果序列化回原语法 = 加载态解析再序列化的结果
    const loaded = mdSchema.node('paragraph', { id: 'test' }, parseInline(src, mdSchema));
    assert.equal(
      serializeInline([...p.content.content], mdSchema),
      serializeInline([...loaded.content.content], mdSchema),
      `输入态与加载态应同构：${src}`,
    );
  }
});

test('serializeInline 把 mark 写回原语法（round-trip 保真）', () => {
  for (const [src, n] of CASES) {
    const p = fired(src, rule(n));
    assert.equal(serializeInline([...p.content.content], mdSchema), src, `写回原语法：${src}`);
  }
});

test('链接属性 href/kind 正确落位', () => {
  const cases = [
    ['[外链](https://example.com/x)', 'ext', 'https://example.com/x'],
    ['[附件](3f2a1b2c3d4e5f60718293a4b5c6d7e8)', 'attach', '3f2a1b2c3d4e5f60718293a4b5c6d7e8'],
    ['[任务](nxkv://task/12)', 'nxkv', 'nxkv://task/12'],
  ];
  for (const [src, kind, href] of cases) {
    const p = fired(src, rule(11));
    const link = [...p.content.content].flatMap((n) => n.marks).find((m) => m.type.name === 'link');
    assert.ok(link, src);
    assert.equal(link.attrs.kind, kind, src);
    assert.equal(link.attrs.href, href, src);
  }
});

test('非法链接目标不触发，保持字面文本', () => {
  for (const src of ['[x](weird-target)', '[x](/relative/path)']) {
    assert.equal(fired(src, rule(11)), null, `非法目标不该成链：${src}`);
  }
});

test('em 不抢 strong：`**x**` 只触发 strong 不触发 em', () => {
  assert.ok(fired('**x**', rule(6)), 'strong 应触发');
  assert.equal(fired('**x**', rule(7)), null, 'em 不该匹配双星');
});

test('标题规则仍在（M1 既有能力不回退）', () => {
  const h = rule(5);
  assert.ok(h, 'heading 规则存在');
  // 标题是 textblockTypeInputRule，正则匹配触发瞬间的「# 」序列（# + 空白收尾）
  assert.match('# ', h.match);
  assert.match('###### ', h.match);
  assert.doesNotMatch('# 标题', h.match);
});

// ── 块级规则：行首语法 → rawBlock（前缀原文逐字保留 + autoEdit） ──────────

// 语法串 / 期望 syntax / 规则序号（list=0 quote=1 codeblock=2 math=3 divider=4）
const BLOCK_CASES = [
  ['- ', 'list', 0],
  ['* ', 'list', 0],
  ['+ ', 'list', 0],
  ['1. ', 'list', 0],
  ['1) ', 'list', 0],
  ['> ', 'quote', 1],
  ['```', 'codeblock', 2],
  ['```js', 'codeblock', 2],
  ['$$ ', 'math', 3],
  ['---', 'divider', 4],
  ['***', 'divider', 4],
];

test('块级规则：行首语法键入即转 rawBlock，前缀逐字保留', () => {
  for (const [src, syntax, idx] of BLOCK_CASES) {
    const node = fired(src, rule(idx));
    assert.ok(node, `规则应触发：${src}`);
    assert.equal(node.type.name, 'rawBlock', `应转成 rawBlock：${src}`);
    assert.equal(node.attrs.syntax, syntax, `syntax 分类应正确：${src}`);
    assert.equal(node.textContent, src, `前缀原文应逐字保留：${src}`);
    assert.equal(node.attrs.autoEdit, true, `转块应带 autoEdit 标记：${src}`);
    assert.equal(node.attrs.id, 'test', `块身份应沿用段落 id：${src}`);
  }
});

test('块级规则：转块后 textContent 即序列化原文（serialize 直通，round-trip 不破）', () => {
  for (const [src, , idx] of BLOCK_CASES) {
    const node = fired(src, rule(idx));
    const doc = mdSchema.node('doc', null, [node]);
    // pmBlockToMd 对 rawBlock 只读 textContent → 逐字节还原
    assert.equal(doc.firstChild.textContent, src, `序列化直通原文：${src}`);
  }
});

test('块级规则不误伤：正文段落不受影响', () => {
  // 正文文本不该触发任何块级规则（可能触发的是 mark/link 规则，结果仍是 paragraph）
  for (const src of ['abc', 'a - b', '见 1. 说明', '--- 结论', '5 > 3', 'a *** b']) {
    const idx = BLOCK_CASES.findIndex(([s]) => src.includes(s));
    if (idx < 0) continue; // 无前缀子串（如 abc）：块级规则无从匹配
    const node = fired(src, rule(BLOCK_CASES[idx][2]));
    if (node) assert.notEqual(node.type.name, 'rawBlock', `正文不该转兜底块：${src}`);
  }
});

test('块级规则：正文段落行首键入 → 整段转块且正文保留（Typora 行为）', () => {
  // 段落已有正文时在行首键入前缀：转块不丢正文，rawBlock 原文 = 前缀 + 残余正文
  const para = mdSchema.node('paragraph', { id: 'p2' }, [mdSchema.text('- '), mdSchema.text('甲')]);
  const doc = mdSchema.node('doc', null, [para]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 3) });
  const listRule = rule(0);
  const match = '- '.match(listRule.match);
  assert.ok(match, '前缀本身匹配规则');
  const tr = listRule.handler(state, match, 1, 3);
  assert.ok(tr, '行首键入前缀应触发转块');
  const after = state.apply(tr).doc.firstChild;
  assert.equal(after.type.name, 'rawBlock', '应转成 rawBlock');
  assert.equal(after.textContent, '- 甲', '前缀+正文逐字保留');
  assert.equal(after.attrs.id, 'p2', '块身份应沿用段落 id');
});

test('块级规则：真实键入时序（text 未进文档）也能触发', () => {
  // 模拟 run() 实际时序：文档只有 '-'，刚键入的 ' ' 只在第 5 参 text 里
  const para = mdSchema.node('paragraph', { id: 'p3' }, [mdSchema.text('-')]);
  const doc = mdSchema.node('doc', null, [para]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });
  const listRule = rule(0);
  const match = listRule.match.exec('- ');
  assert.ok(match, '既有文本+待键入字符应匹配规则');
  const tr = listRule.handler(state, match, 1, 2, ' ');
  assert.ok(tr, '真实键入时序应触发');
  const after = state.apply(tr).doc.firstChild;
  assert.equal(after.type.name, 'rawBlock', '应转成 rawBlock');
  assert.equal(after.textContent, '- ', '前缀逐字保留');
});
