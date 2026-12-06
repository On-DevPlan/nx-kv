// 兜底块（图片/代码块/表格）的键盘删除语义：joinBackward/joinForward 对无 contentDOM
// 的原子块无效，光标贴边按退格/Delete 必须由 deleteAdjacentRawBlock 接管。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, TextSelection } from 'prosemirror-state';
import { mdSchema } from '../../src/web/frontend/modules/md/pm/schema.js';
import { deleteAdjacentRawBlock } from '../../src/web/frontend/components/md/editor/block-ops.js';

const raw = (syntax, text) => mdSchema.node('rawBlock', { syntax, id: `raw-${syntax}` }, text ? [mdSchema.text(text)] : []);
const para = (text, id = 'p') => mdSchema.node('paragraph', { id }, text ? [mdSchema.text(text)] : []);

/** 构造文档 + 把光标放到第 index 块内 offset 个字符处（offset=0 即行首）。 */
function at(doc, index, offset) {
  const offs = [];
  doc.forEach((_n, off) => offs.push(off));
  const pos = offs[index] + 1 + offset;
  return EditorState.create({ doc, selection: TextSelection.create(doc, pos) });
}

/** 跑一次 command，返回 { handled, doc }。 */
function run(command, state) {
  let next = null;
  const handled = command(state, (tr) => { next = state.apply(tr); });
  return { handled, doc: next ? next.doc : state.doc, state: next };
}

test('图片块后的空段落行首按退格：删掉图片块，光标留在这段', () => {
  const img = raw('image', '![](/api/file/content/abc)');
  const doc = mdSchema.node('doc', null, [para('前文'), img, para('')]);
  const state = at(doc, 2, 0);
  const { handled, doc: next, state: after } = run(deleteAdjacentRawBlock('back'), state);
  assert.equal(handled, true);
  assert.equal(next.childCount, 2);
  assert.equal(next.child(1).type.name, 'paragraph');
  // 光标仍在第二个段落内（内容为空时允许落在 1）
  assert.ok(after.selection.from >= next.child(0).nodeSize);
});

test('段落末尾按 Delete：删掉后面的图片块，光标留在段尾', () => {
  const img = raw('image', '![](/api/file/content/abc)');
  const doc = mdSchema.node('doc', null, [para('说明'), img, para('尾巴')]);
  const state = at(doc, 0, '说明'.length);
  const { handled, doc: next, state: after } = run(deleteAdjacentRawBlock('forward'), state);
  assert.equal(handled, true);
  assert.equal(next.childCount, 2);
  assert.equal(next.child(1).type.name, 'paragraph');
  // 未跨段合并：光标停在原段落内
  assert.ok(after.selection.from <= next.child(0).nodeSize);
});

test('光标在段落中间不接管（留给默认退格）', () => {
  const img = raw('image', '![](x)');
  const doc = mdSchema.node('doc', null, [para(''), img, para('abc')]);
  const state = at(doc, 2, 1);
  assert.equal(deleteAdjacentRawBlock('back')(state), false);
});

test('相邻是列表真节点（M2）时不动手（贴边退格由原生 joinBackward 接管）', () => {
  const item = mdSchema.node('listItem', null, [mdSchema.node('paragraph', null, [mdSchema.text('甲')])]);
  const list = mdSchema.node('bulletList', { id: 'l' }, [item]);
  const doc = mdSchema.node('doc', null, [list, para('')]);
  const state = at(doc, 1, 0);
  assert.equal(deleteAdjacentRawBlock('back')(state), false);
});

test('光标在列表项/引用行内的段落不接管（$from.depth !== 1 原生命令处理）', () => {
  const item = mdSchema.node('listItem', null, [mdSchema.node('paragraph', null, [mdSchema.text('甲')])]);
  const doc = mdSchema.node('doc', null, [mdSchema.node('bulletList', { id: 'l' }, [item])]);
  // 光标在项内段落行中（pos = 块1 + 项1 + 段1 + 1）
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
  assert.equal(deleteAdjacentRawBlock('back')(state), false);
});

test('没有相邻兜底块时返回 false，不影响 baseKeymap', () => {
  const doc = mdSchema.node('doc', null, [para('a'), para('')]);
  const state = at(doc, 1, 0);
  assert.equal(deleteAdjacentRawBlock('back')(state), false);
  assert.equal(deleteAdjacentRawBlock('forward')(state), false);
});
