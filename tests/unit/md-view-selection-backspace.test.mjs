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
