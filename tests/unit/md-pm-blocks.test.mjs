// M3 原子块（divider/codeBlock/mathBlock/image）命令级护栏：
// 代码/数学键盘三件套镜像 BlockNote CodeKeyboardShortcutsExtension 语义。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, TextSelection } from 'prosemirror-state';
import { mdSchema } from '../../src/web/frontend/modules/md/pm/schema.js';
import { rawBlockKeymap } from '../../src/web/frontend/components/md/editor/block-ops.js';

const text = (s) => mdSchema.text(s);
const para = (s, id = 'p') => mdSchema.node('paragraph', { id }, s ? [text(s)] : []);
const code = (body, open = '```', close = '') => {
  const lines = body === '' ? 0 : body.split('\n').length;
  return mdSchema.node('codeBlock', { id: 'c', fenceOpen: open, fenceClose: close, bodyLines: lines }, body ? [text(body)] : []);
};
const math = (body, close = '$$') => {
  const lines = body === '' ? 0 : body.split('\n').length;
  return mdSchema.node('mathBlock', { id: 'm', open: '$$', close, bodyLines: lines }, body ? [text(body)] : []);
};

function run(command, state) {
  let next = null;
  const view = { state, focus() {}, endOfTextblock: () => true, dispatch: (tr) => { next = view.state.apply(tr); view.state = next; } };
  const handled = command(state, view.dispatch, view);
  return { handled, doc: next ? next.doc : state.doc, state: next };
}

/** 光标放到 doc 里 pos（code/math 顶块时正文起点 = 1，正文内偏移 +off）。 */
const at = (doc, pos) => EditorState.create({ doc, selection: TextSelection.create(doc, pos) });

test('Delete 在空代码块内：删整块', () => {
  const doc = mdSchema.node('doc', null, [code(''), para('尾段')]);
  const { handled, doc: next } = run(rawBlockKeymap().Delete, at(doc, 1));
  assert.equal(handled, true);
  assert.equal(next.childCount, 1);
  assert.equal(next.child(0).type.name, 'paragraph');
});

test('Tab 在代码块内：插两个空格', () => {
  const doc = mdSchema.node('doc', null, [code('甲')]);
  const { handled, doc: next } = run(rawBlockKeymap().Tab, at(doc, 1));
  assert.equal(handled, true);
  assert.equal(next.child(0).textContent, '  甲');
});

test('Enter 在代码块行中：插入换行（不许 splitBlock 拆块）', () => {
  const doc = mdSchema.node('doc', null, [code('甲乙')]);
  const { handled, doc: next } = run(rawBlockKeymap().Enter, at(doc, 2));
  assert.equal(handled, true);
  assert.equal(next.childCount, 1, '仍是单块');
  assert.equal(next.child(0).textContent, '甲\n乙');
});

test('Enter 在代码块末尾且双换行收尾：出块（删双换行，BlockNote 口径）', () => {
  const doc = mdSchema.node('doc', null, [code('甲\n\n')]);
  const { handled, doc: next, state } = run(rawBlockKeymap().Enter, at(doc, 1 + '甲\n\n'.length));
  assert.equal(handled, true);
  assert.equal(next.child(0).type.name, 'codeBlock');
  assert.equal(next.child(0).textContent, '甲');
  assert.equal(next.child(1).type.name, 'paragraph', '块后补段落收光标');
  assert.ok(state.selection.from >= next.child(0).nodeSize);
});

test('Enter 在代码块末尾单换行：只加一个换行，不出块', () => {
  const doc = mdSchema.node('doc', null, [code('甲\n')]);
  const { handled, doc: next } = run(rawBlockKeymap().Enter, at(doc, 3));
  assert.equal(handled, true);
  assert.equal(next.childCount, 1);
  assert.equal(next.child(0).textContent, '甲\n\n');
});

test('Enter 在数学块末尾：直接出块', () => {
  const doc = mdSchema.node('doc', null, [math('\\frac{1}{2}'), para('尾')]);
  const { handled, doc: next, state } = run(rawBlockKeymap().Enter, at(doc, 12)); // 正文尾 = 1 + 11
  assert.equal(handled, true);
  assert.equal(next.child(0).type.name, 'mathBlock');
  assert.equal(next.child(1).type.name, 'paragraph', '光标去块后既有段落');
  assert.ok(state.selection.from >= next.child(0).nodeSize);
});

test('Mod-Alt-c：顶层段落转代码块，文本与块 id 沿用', () => {
  const doc = mdSchema.node('doc', null, [para('代码行', 'p9')]);
  const { handled, doc: next } = run(rawBlockKeymap()['Mod-Alt-c'], at(doc, 1));
  assert.equal(handled, true);
  assert.equal(next.child(0).type.name, 'codeBlock');
  assert.equal(next.child(0).textContent, '代码行');
  assert.equal(next.child(0).attrs.id, 'p9');
  assert.equal(next.child(0).attrs.fenceOpen, '```');
});

// ── 引用行 Enter（BlockNote/Typora 口径）：非空行拆行保持引用，空行才出块 ──
// 此前「末行任意光标位→出块」把行中 Enter 也拦截：单行引用永远拆不出第二行。

const ql = (s) => mdSchema.node('quoteLine', { qi: '', qs: '> ' }, s ? [text(s)] : []);
const bqn = (...lines) => mdSchema.node('blockquote', null, lines);

test('Enter 在引用非空行：拆行保持引用，qs 前缀原文沿用', () => {
  const doc = mdSchema.node('doc', null, [bqn(ql('引用内容'))]);
  // 行中（引用|内容）：文本起点 = 2（块开 + 行开）
  const mid = run(rawBlockKeymap().Enter, at(doc, 4));
  assert.equal(mid.doc.child(0).type.name, 'blockquote', '仍是引用块');
  assert.equal(mid.doc.child(0).childCount, 2, '拆成两行');
  assert.equal(mid.doc.child(0).child(0).textContent, '引用');
  assert.equal(mid.doc.child(0).child(1).textContent, '内容');
  assert.equal(mid.doc.child(0).child(1).attrs.qs, '> ', '新行沿用 qs 前缀原文');
  // 行尾：拆出空引用行（第二次 Enter 才出块）
  const end = run(rawBlockKeymap().Enter, at(doc, 2 + '引用内容'.length));
  assert.equal(end.doc.child(0).childCount, 2);
  assert.equal(end.doc.child(0).child(1).textContent, '');
});

test('引用末行两次 Enter：先拆空行、再删行出块到引用后（两步退出）', () => {
  const doc = mdSchema.node('doc', null, [bqn(ql('引用内容'))]);
  const step1 = run(rawBlockKeymap().Enter, at(doc, 2 + '引用内容'.length));
  assert.equal(step1.doc.childCount, 1, '第一步仍在引用块内');
  // 拆出的空引用行位置：行1 = 1..7（4字+2），空行 = 7..9，光标 8
  const step2 = run(rawBlockKeymap().Enter, at(step1.doc, 8));
  assert.equal(step2.doc.child(0).type.name, 'blockquote');
  assert.equal(step2.doc.child(0).childCount, 1, '空行删掉');
  assert.equal(step2.doc.child(1).type.name, 'paragraph', '引用是末块：出块补段落');
  assert.ok(step2.state && step2.state.selection.$from.parent.type.name === 'paragraph', '光标在引用后的段落');
});

test('Enter 在空引用行（多行中间）：删行，光标吸到下一行行首', () => {
  const doc = mdSchema.node('doc', null, [bqn(ql('首行'), ql(''), ql('次行'))]);
  // 行1 = 1..5，空行 = 5..7，光标 6
  const r = run(rawBlockKeymap().Enter, at(doc, 6));
  assert.equal(r.doc.child(0).childCount, 2);
  assert.equal(r.doc.child(0).child(0).textContent, '首行');
  assert.equal(r.doc.child(0).child(1).textContent, '次行');
  assert.ok(r.state && r.state.selection.$from.parent.textContent === '次行', '光标在次行行首');
});

test('Enter 在空引用行（多行末行）：删行出块，引用是末块时补段落', () => {
  const doc = mdSchema.node('doc', null, [bqn(ql('首行'), ql(''))]);
  const r = run(rawBlockKeymap().Enter, at(doc, 6));
  assert.equal(r.doc.child(0).type.name, 'blockquote');
  assert.equal(r.doc.child(0).childCount, 1);
  assert.equal(r.doc.child(1).type.name, 'paragraph', '末块之后补段落');
  assert.ok(r.state && r.state.selection.$from.parent.type.name === 'paragraph');
});

test('Enter 在空引用单行：整块换段落（既有 M1 行为不回退）', () => {
  const doc = mdSchema.node('doc', null, [bqn(ql('')), para('尾段', 'p2')]);
  const r = run(rawBlockKeymap().Enter, at(doc, 2));
  assert.equal(r.doc.child(0).type.name, 'paragraph');
  assert.equal(r.doc.child(0).textContent, '');
  assert.equal(r.doc.child(1).textContent, '尾段');
});
