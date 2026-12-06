// PM 行内输入规则测试：键入定界符 → mark 结构，且与加载态 parseInline 同构
// （转换结果经 serializeInline 必须写回原语法——round-trip 逐字节不破的保证）。
// 块级规则（0-5）：行首语法 → 真节点（list/quote）/ rawBlock（codeblock/math/divider）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, TextSelection } from 'prosemirror-state';
import { buildMdInputRules } from '../../src/web/frontend/modules/md/pm/input-rules.js';
import { parseInline, serializeInline } from '../../src/web/frontend/modules/md/pm/inline.js';
import { mdSchema } from '../../src/web/frontend/modules/md/pm/schema.js';

const rules = buildMdInputRules(mdSchema);

/**
 * 规则序号：0=list wrap 1=task box 2=quote wrap 3=codeblock 4=math 5=divider
 * 6=heading 7=strong 8=em 9=strike 10=code 11=highlight 12=link。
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
  ['**粗体**', 7, 'strong', '粗体'],
  ['*斜体*', 8, 'em', '斜体'],
  ['~~删除~~', 9, 'strike', '删除'],
  ['`代码`', 10, 'code', '代码'],
  ['==高亮==', 11, 'highlight', '高亮'],
  ['[外链](https://example.com/x)', 12, 'link', '外链'],
  ['[附件](3f2a1b2c3d4e5f60718293a4b5c6d7e8)', 12, 'link', '附件'],
  ['[任务](nxkv://task/12)', 12, 'link', '任务'],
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
    const p = fired(src, rule(12));
    const link = [...p.content.content].flatMap((n) => n.marks).find((m) => m.type.name === 'link');
    assert.ok(link, src);
    assert.equal(link.attrs.kind, kind, src);
    assert.equal(link.attrs.href, href, src);
  }
});

test('非法链接目标不触发，保持字面文本', () => {
  for (const src of ['[x](weird-target)', '[x](/relative/path)']) {
    assert.equal(fired(src, rule(12)), null, `非法目标不该成链：${src}`);
  }
});

test('em 不抢 strong：`**x**` 只触发 strong 不触发 em', () => {
  assert.ok(fired('**x**', rule(7)), 'strong 应触发');
  assert.equal(fired('**x**', rule(8)), null, 'em 不该匹配双星');
});

test('标题规则仍在（M1 既有能力不回退）', () => {
  const h = rule(6);
  assert.ok(h, 'heading 规则存在');
  // 标题是 textblockTypeInputRule，正则匹配触发瞬间的「# 」序列（# + 空白收尾）
  assert.match('# ', h.match);
  assert.match('###### ', h.match);
  assert.doesNotMatch('# 标题', h.match);
});

// ── 块级规则（M2）：list/quote 键入即包真节点；codeblock/math/divider 仍走 rawBlock ──

/** 模拟真实键入时序：光标停在 beforeText 尾，typed 只在第 5 参里（尚未进文档），rest 是光标后的既有正文。 */
function firedTyping(beforeText, typed, r, rest = '') {
  const para = mdSchema.node('paragraph', { id: 'test' }, beforeText + rest ? [mdSchema.text(beforeText + rest)] : []);
  const doc = mdSchema.node('doc', null, [para]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1 + beforeText.length) });
  const full = beforeText + typed;
  const match = full.match(r.match);
  if (!match) return null;
  const tr = r.handler(state, match, 1, 1 + beforeText.length, typed);
  if (!tr) return null;
  return state.apply(tr).doc.firstChild;
}

test('M2 块级规则：行首键入列表前缀 → 包进 bulletList/orderedList', () => {
  const cases = [
    ['- ', 'bulletList'],
    ['* ', 'bulletList'],
    ['+ ', 'bulletList'],
    ['1. ', 'orderedList'],
    ['1) ', 'orderedList'],
  ];
  for (const [src, want] of cases) {
    const node = firedTyping('', src, rule(0));
    assert.ok(node, `规则应触发：${src}`);
    assert.equal(node.type.name, want, `应包成 ${want}：${src}`);
    assert.equal(node.childCount, 1);
    const it = node.child(0);
    assert.equal(it.type.name, 'listItem', src);
    assert.equal(it.textContent, '', '正文应保持为空');
    assert.equal(it.attrs.num != null, want === 'orderedList', `有序/无序判定：${src}`);
    assert.equal(node.attrs.id, 'test', '块身份应沿用段落 id');
  }
});

test('M2 块级规则：带正文的段落行首键入前缀 → 正文原样切进首项（Typora 行为）', () => {
  const node = firedTyping('- ', '', rule(0), '甲');
  assert.ok(node, '应触发');
  assert.equal(node.type.name, 'bulletList');
  assert.equal(node.child(0).textContent, '甲', '正文应保留在首项段落');
  assert.equal(node.attrs.id, 'test');
});

test('M2 块级规则：真实键入时序（text 未进文档）也能触发', () => {
  // 文档只有 '-'，刚键入的 ' ' 只在第 5 参 text 里
  const node = firedTyping('-', ' ', rule(0));
  assert.ok(node, '真实键入时序应触发');
  assert.equal(node.type.name, 'bulletList');
  assert.equal(node.child(0).textContent, '');
});

test('M2 块级规则：行首键入 > → 包进 blockquote/quoteLine', () => {
  const node = firedTyping('> ', '', rule(2));
  assert.ok(node, '引用规则应触发');
  assert.equal(node.type.name, 'blockquote');
  assert.equal(node.child(0).type.name, 'quoteLine');
  assert.equal(node.child(0).attrs.qs, '> ');
  const withBody = firedTyping('> ', '', rule(2), '引用正文');
  assert.equal(withBody.child(0).textContent, '引用正文');
});

test('M2 块级规则：空列表项行首键入 [ ] / [x] → box 落 attrs，键入文本清掉', () => {
  // listItem > paragraph，光标在空段落里
  const mkState = (box) => {
    const it = mdSchema.node('listItem', null, [mdSchema.node('paragraph', null, box ? [mdSchema.text(box)] : [])]);
    const doc = mdSchema.node('doc', null, [mdSchema.node('bulletList', { id: 'l' }, [it])]);
    return EditorState.create({ doc, selection: TextSelection.create(doc, 3 + box.length) });
  };
  for (const [typed, want] of [['[ ] ', '[ ]'], ['[x] ', '[x]'], ['[X] ', '[X]']]) {
    const state = mkState(typed.slice(0, -1)); // 文档里已有 '['、'[x' 等，最后一段是刚键入的
    const r = rule(1);
    const match = typed.match(r.match);
    assert.ok(match, `box 规则应匹配：${typed}`);
    const tr = r.handler(state, match, 3, 3 + typed.slice(0, -1).length, typed.slice(-1));
    assert.ok(tr, `box 规则应触发：${typed}`);
    const after = state.apply(tr);
    const it = after.doc.firstChild.child(0);
    assert.equal(it.attrs.box, want, `box 应落 attrs：${typed}`);
    assert.equal(it.textContent, '', '键入的 box 文本应清掉');
  }
});

test('M2 块级规则：codeblock/math/divider 仍转 rawBlock，前缀逐字保留', () => {
  const cases = [
    ['```', 3, 'codeblock'],
    ['```js', 3, 'codeblock'],
    ['$$ ', 4, 'math'],
    ['---', 5, 'divider'],
    ['***', 5, 'divider'],
  ];
  for (const [src, idx, syntax] of cases) {
    const node = firedTyping('', src, rule(idx));
    assert.ok(node, `规则应触发：${src}`);
    assert.equal(node.type.name, 'rawBlock', `应转成 rawBlock：${src}`);
    assert.equal(node.attrs.syntax, syntax, `syntax 分类应正确：${src}`);
    assert.equal(node.textContent, src, `前缀原文应逐字保留：${src}`);
    assert.equal(node.attrs.autoEdit, true, `转块应带 autoEdit 标记：${src}`);
    assert.equal(node.attrs.id, 'test', `块身份应沿用段落 id：${src}`);
  }
});

test('块级规则不误伤：正文段落不受影响', () => {
  // 正文文本不该触发任何块级规则（可能触发的是 mark/link 规则，结果仍是 paragraph）
  for (const src of ['abc', 'a - b', '见 1. 说明', '--- 结论', '5 > 3', 'a *** b']) {
    const idx = [['-', 0], ['> ', 2], ['```', 3], ['$$ ', 4], ['---', 5]].find(([s]) => src.includes(s));
    if (!idx) continue; // 无前缀子串（如 abc）：块级规则无从匹配
    const node = firedTyping(src, '', rule(idx[1]));
    if (node) assert.notEqual(node.type.name, 'rawBlock', `正文不该转兜底块：${src}`);
  }
});
