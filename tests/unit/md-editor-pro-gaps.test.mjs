import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');

test('PM 保留图片渲染、附件粘贴与拖放', () => {
  const raw = read('src/web/frontend/components/md/editor/raw-block-view.ts');
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  assert.match(raw, /renderMarkdownHtml/);
  assert.match(raw, /toggleNthTodo/);
  assert.match(editor, /handlePaste/);
  assert.match(editor, /handleDrop/);
  assert.match(editor, /bodyOffsetOf/);
});

test('PM 接入查找、斜杠菜单与 @ 附件', () => {
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  assert.match(editor, /'Mod-f'/);
  assert.match(editor, /EditorFindBar/);
  assert.match(editor, /filterSlashCmds/);
  assert.match(editor, /SlashMenu/);
  assert.match(editor, /useAttachPicker/);
});

test('所有编辑入口不再引用旧 MdPanes', () => {
  const paths = [
    'src/web/frontend/page/dir/task.tsx',
    'src/web/frontend/page/doc/index.tsx',
    'src/web/frontend/components/md/composer/composer-panel.tsx',
    'src/web/frontend/components/md/pm/pm-editor-host.tsx',
  ];
  for (const path of paths) assert.doesNotMatch(read(path), /MdPanes|kernel=legacy|md-panes/);
});
