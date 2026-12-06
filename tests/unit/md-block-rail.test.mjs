import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EditorState } from 'prosemirror-state';
import { mdSchema } from '../../src/web/frontend/modules/md/pm/schema.js';
import { moveBlockInList, reindexAfterMove } from '../../src/web/frontend/modules/md/md-edit-ops.js';
import { runBlockOp } from '../../src/web/frontend/components/md/editor/block-ops.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');

test('块移动纯函数保持源块落点与下标重排语义', () => {
  assert.deepEqual(moveBlockInList(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveBlockInList(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.equal(reindexAfterMove(0, 0, 2), 2);
  assert.equal(reindexAfterMove(1, 2, 0), 2);
});

test('PM 不再渲染块前三个图标按钮，块操作改走快捷键与右键菜单', () => {
  const plugin = read('src/web/frontend/components/md/editor/pm-plugins.ts');
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  const ops = read('src/web/frontend/components/md/editor/block-ops.ts');
  const css = read('src/web/frontend/components/md/pm/pm.css');
  for (const src of [plugin, editor]) {
    assert.doesNotMatch(src, /blockRailPlugin/);
    assert.doesNotMatch(src, /data-pm-drag/);
    assert.doesNotMatch(src, /data-pm-op/);
  }
  assert.doesNotMatch(editor, /text\/x-nxkv-block/);
  assert.doesNotMatch(css, /mdw-pm-block-rail|mdw-pm-rail-/);
  assert.match(editor, /addEventListener\('contextmenu'/);
  assert.doesNotMatch(editor, /'Alt-ArrowUp'|'Alt-ArrowDown'/);
  assert.match(editor, /insertBlockAfter/);
  assert.match(ops, /export function insertBlockAfter/);
  assert.match(ops, /export function runBlockOp/);
});

test('块「上移/下移」已删除（#319）：菜单无此项，runBlockOp 对 up/down 不改文档', () => {
  const menu = read('src/web/frontend/components/md/menus/block-menu.tsx');
  assert.doesNotMatch(menu, /上移|下移/);
  assert.match(menu, /复制块/);
  const doc = mdSchema.node('doc', null, [
    mdSchema.node('paragraph', { id: 'a' }, [mdSchema.text('A')]),
    mdSchema.node('paragraph', { id: 'b' }, [mdSchema.text('BBBB')]),
  ]);
  for (const op of ['up', 'down']) {
    let next = null;
    const view = {
      state: EditorState.create({ doc }),
      dispatch: (tr) => { next = view.state.apply(tr); },
    };
    runBlockOp(view, 'b', op);
    assert.equal(next, null, `op=${op} 不应再派发事务`);
  }
});

test('斜杠浮层键盘交互接入 PM（↑↓/Enter/Esc 不再空转）', () => {
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  const plugin = read('src/web/frontend/components/md/editor/pm-plugins.ts');
  const menu = read('src/web/frontend/components/md/menus/slash-menu.tsx');
  assert.match(plugin, /overlayKeysPlugin/);
  assert.match(plugin, /handleKeyDown/);
  assert.match(editor, /overlayKeysPlugin\(onOverlayKey\)/);
  assert.match(editor, /slashOverlayKey\(event, slashRef, setSlashBoth, applySlash\)/);
  assert.match(menu, /export function handleSlashKey/);
  assert.match(menu, /export function slashOverlayKey/);
  assert.match(menu, /handleSlashKey\(event, ref/);
});

test('rawBlock 点击可定位光标（stopEvent 精细拦截 + Enter 退出）', () => {
  const view = read('src/web/frontend/components/md/editor/raw-block-view.ts');
  const ops = read('src/web/frontend/components/md/editor/block-ops.ts');
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  assert.doesNotMatch(view, /stopEvent\(\)\s*\{\s*return true/);
  assert.match(view, /stopEvent\(event: Event\)/);
  // 源码编辑态底层是 contenteditable div，不是 textarea（反馈：不要文本框）
  assert.match(view, /\.mdw-pm-raw-src/);
  assert.doesNotMatch(view, /createElement\('textarea'\)|HTMLTextAreaElement/);
  assert.match(ops, /export function exitRawBlockKey/);
  assert.match(ops, /NodeSelection/);
  // 块级按键收在 block-ops 的 rawBlockKeymap（Enter 送光标出块）
  assert.match(ops, /exitRawBlockKey\('Enter'\)/);
  assert.match(editor, /\.\.\.rawBlockKeymap\(\)/);
});

test('M2 列表/引用真节点底层全 DIV（标记/正文无 span；原子块无 textarea）', () => {
  const view = read('src/web/frontend/components/md/pm/list-item-view.ts');
  const raw = read('src/web/frontend/components/md/editor/raw-block-view.ts');
  assert.match(view, /createElement\('div'\)/);
  assert.doesNotMatch(view, /createElement\('span'\)/);
  assert.doesNotMatch(raw, /createElement\('span'\)/);
});

test('编辑区不吃全局 :focus-visible 黑框（contenteditable 总是匹配该伪类）', () => {
  const css = read('src/web/frontend/components/md/pm/pm.css');
  assert.match(css, /\.mdw-pm-raw-src:focus-visible\{outline:none/);
});
