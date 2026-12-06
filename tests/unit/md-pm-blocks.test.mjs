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
