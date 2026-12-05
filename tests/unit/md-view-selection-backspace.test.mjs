import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');

test('PM 划选只走统一浮层，不再被页面 mouseup 覆盖', () => {
  const task = read('src/web/frontend/page/dir/task.tsx');
  const hook = read('src/web/frontend/page/dir/task-sel-menu.ts');
  assert.doesNotMatch(task, /onPreviewMouseUp|placeSelMenu|blockRange/);
  assert.match(hook, /onEditorTextSel/);
  assert.match(task, /onTextSel=\{onEditorTextSel\}/);
});

test('PM 浮层复制与删除走编辑器命令面', () => {
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  const task = read('src/web/frontend/page/dir/task.tsx');
  assert.match(editor, /deleteSelection/);
  assert.match(editor, /copySelection/);
  assert.match(task, /deleteSelection\?\.\(\)/);
  assert.match(task, /copySelection\?\.\(\)/);
});

test('划线期间不出选区浮层：拖动中只记选区，松手后防抖落位', () => {
  const hook = read('src/web/frontend/page/dir/task-sel-menu.ts');
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  const emitter = read('src/web/frontend/components/md/editor/sel-emit.ts');
  // 拖动期间不得 setSelMenu：pending 只存最后一次选区，dragging 时直接 return
  assert.match(hook, /dragging\.current/);
  assert.match(hook, /pending\.current = info/);
  assert.match(hook, /if \(dragging\.current\) return;/);
  assert.match(hook, /mouseup/);
  assert.match(hook, /setTimeout\(flush, SHOW_DELAY\)/);
  // 源头按帧合并，coordsAtPos 每帧只算一次
  assert.match(editor, /createSelEmitter/);
  assert.match(editor, /selEmit\.schedule\(\)/);
  assert.match(editor, /selEmit\.cancel\(\)/);
  assert.match(emitter, /requestAnimationFrame/);
  assert.match(emitter, /cancelAnimationFrame/);
});
