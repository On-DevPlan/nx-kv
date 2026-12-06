// M2 列表/引用真节点的命令级护栏：Enter 拆项/空项出列表、Tab 缩进升格、
// 引用行出块、贴边删除不再接管列表。跑在纯 PM state 上（无 DOM）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, TextSelection } from 'prosemirror-state';
import { mdSchema } from '../../src/web/frontend/modules/md/pm/schema.js';
import {
  deleteAdjacentRawBlock, quoteLineEnter, rawBlockKeymap,
} from '../../src/web/frontend/components/md/editor/block-ops.js';

const text = (s) => mdSchema.text(s);
const para = (s, id = 'p') => mdSchema.node('paragraph', { id }, s ? [text(s)] : []);
const item = (s, attrs = {}) => mdSchema.node('listItem', attrs, [mdSchema.node('paragraph', null, s ? [text(s)] : [])]);
const bullet = (items, id = 'l') => mdSchema.node('bulletList', { id }, items);
const ordered = (items, id = 'ol') => mdSchema.node('orderedList', { id }, items);
const qline = (s, attrs = {}) => mdSchema.node('quoteLine', attrs, s ? [text(s)] : []);
const quote = (lines, id = 'q') => mdSchema.node('blockquote', { id }, lines);
const raw = (syntax, s) => mdSchema.node('rawBlock', { syntax, id: `raw-${syntax}` }, s ? [text(s)] : []);

/** 把光标放到第一处指定文本的 offset 字符处。 */
function at(doc, str, offset = 0) {
  let pos = -1;
  doc.descendants((n, p) => { if (pos < 0 && n.isText && n.text === str) pos = p; });
  assert.ok(pos >= 0, `doc 里找不到文本：${str}`);
  return EditorState.create({ doc, selection: TextSelection.create(doc, pos + offset) });
}

/** 显式 pos 构造光标（空 textblock 场景没有文本可锚）。 */
const atPos = (doc, pos) => EditorState.create({ doc, selection: TextSelection.create(doc, pos) });

/** 跑一次 command；注入最小 view shim（命令收尾要 view.dispatch/focus；可能连派多个 tr）。 */
function run(command, state) {
  let next = null;
  const view = {
    state,
    focus() {},
    dispatch: (tr) => { next = view.state.apply(tr); view.state = next; },
  };
  const handled = command(state, view.dispatch, view);
  return { handled, doc: next ? next.doc : state.doc, state: next };
}

/** 列表内第一个空段落的 content 起点（空项/空引用行定位用）。 */
function emptyParaPos(doc) {
  let pos = -1;
  doc.descendants((n, p) => { if (pos < 0 && n.type.name === 'paragraph' && n.content.size === 0) pos = p + 1; });
  return pos;
}

test('Enter 在列表项行中：光标处拆出新项，后续项不受影响', () => {
  const doc = mdSchema.node('doc', null, [bullet([item('甲乙'), item('丙')])]);
  const { handled, doc: next } = run(rawBlockKeymap().Enter, at(doc, '甲乙', 1));
  assert.equal(handled, true);
  assert.equal(next.childCount, 1);
  const list = next.child(0);
  assert.equal(list.childCount, 3);
  assert.equal(list.child(0).textContent, '甲');
  assert.equal(list.child(1).textContent, '乙');
  assert.equal(list.child(2).textContent, '丙');
});

test('Enter 在空项（末项）：出列表，光标落到块后段落', () => {
  const doc = mdSchema.node('doc', null, [bullet([item('甲'), item('')])]);
  const { handled, doc: next, state } = run(rawBlockKeymap().Enter, atPos(doc, emptyParaPos(doc)));
  assert.equal(handled, true);
  assert.equal(next.childCount, 2);
  assert.equal(next.child(0).type.name, 'bulletList');
  assert.equal(next.child(0).childCount, 1, '空项应被移除');
  assert.equal(next.child(1).type.name, 'paragraph');
  assert.ok(state.selection.from >= next.child(0).nodeSize, '光标应在新段落');
});

test('Enter 在普通项末尾：续一个新项（沿用同前缀结构）', () => {
  const doc = mdSchema.node('doc', null, [bullet([item('甲')])]);
  const { handled, doc: next } = run(rawBlockKeymap().Enter, at(doc, '甲', 1));
  assert.equal(handled, true);
  assert.equal(next.child(0).childCount, 2);
  assert.equal(next.child(0).child(1).textContent, '');
});

test('Tab 缩进第二项成嵌套子列表；Shift-Tab 升格还原', () => {
  const doc = mdSchema.node('doc', null, [bullet([item('甲'), item('乙')])]);
  const sunk = run(rawBlockKeymap().Tab, at(doc, '乙'));
  assert.equal(sunk.handled, true);
  const list = sunk.doc.child(0);
  assert.equal(list.childCount, 1, '乙 应嵌进甲下');
  const nested = list.child(0).lastChild;
  assert.equal(nested.type.name, 'bulletList');
  assert.equal(nested.child(0).textContent, '乙');
  const lifted = run(rawBlockKeymap()['Shift-Tab'], sunk.state);
  assert.equal(lifted.handled, true);
  assert.equal(lifted.doc.child(0).childCount, 2, '升格后回到平铺两项');
});

test('待办项结构：box 落 attrs，序列化原料齐全', () => {
  const doc = mdSchema.node('doc', null, [bullet([
    item('待办', { indent: '', marker: '-', box: '[ ]', num: null, delim: '.' }),
    item('完成', { indent: '', marker: '-', box: '[x]', num: null, delim: '.' }),
  ])]);
  assert.equal(doc.child(0).child(0).attrs.box, '[ ]');
  assert.equal(doc.child(0).child(1).attrs.box, '[x]');
});

test('有序列表结构：num/delim 落 attrs', () => {
  const doc = mdSchema.node('doc', null, [ordered([
    item('括号', { num: 1, delim: ')' }),
    item('点号', { num: 3, delim: '.' }),
  ])]);
  assert.equal(doc.child(0).child(0).attrs.delim, ')');
  assert.equal(doc.child(0).child(1).attrs.num, 3);
});

test('引用行 Enter：非空行一律 false 落给 splitBlock；空行删行/出块（BlockNote 口径）', () => {
  // 末行非空（光标在行中）→ false：拆行保持引用，不再出块（旧行为吞掉行中 Enter，
  // 单行引用永远拆不出第二行——行为级护栏见 md-pm-blocks.test.mjs 引用组）
  const last = mdSchema.node('doc', null, [quote([qline('第一行'), qline('第二行')]), para('尾段')]);
  assert.equal(quoteLineEnter(at(last, '第二行', 1)), false);
  // 空行（末行）→ 删行出块到引用后（这里引用是末块，补段落）
  const withEmpty = mdSchema.node('doc', null, [quote([qline('有字'), qline('')])]);
  const emptied = run(quoteLineEnter, atPos(withEmpty, 6));
  assert.equal(emptied.handled, true);
  assert.equal(emptied.doc.child(0).childCount, 1);
  assert.equal(emptied.doc.child(1).type.name, 'paragraph');
  // 整块只剩一个空引用行 → 出块成段落（光标 pos = 块开 1 + 行开 1 = 2）
  const onlyEmpty = mdSchema.node('doc', null, [quote([qline('')])]);
  const solo = run(quoteLineEnter, atPos(onlyEmpty, 2));
  assert.equal(solo.handled, true);
  assert.equal(solo.doc.child(0).type.name, 'paragraph');
  // 行中非末行 → false，落给 splitBlock 做行内换行
  const mid = mdSchema.node('doc', null, [quote([qline('第一行'), qline('第二行')])]);
  assert.equal(quoteLineEnter(at(mid, '第一行', 1)), false);
});

test('贴边退格不接管列表（原生 joinBackward 负责把段落并进列表项）', () => {
  const doc = mdSchema.node('doc', null, [bullet([item('甲')]), para('')]);
  assert.equal(deleteAdjacentRawBlock('back')(at(doc, '甲')), false);
});

test('贴边退格仍接管原子兜底块（图片/代码块）', () => {
  const img = raw('image', '![](x)');
  const doc = mdSchema.node('doc', null, [img, para('')]);
  const { handled, doc: next } = run(deleteAdjacentRawBlock('back'), atPos(doc, img.nodeSize + 1));
  assert.equal(handled, true);
  assert.equal(next.childCount, 1);
});
