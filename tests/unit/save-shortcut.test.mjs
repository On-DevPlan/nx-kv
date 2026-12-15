// Ctrl/⌘+S：浏览器「保存网页」永不触发；编辑面板打开时按焦点归属保存（别存错页）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickSaveScope } from '../../src/web/frontend/modules/save-shortcut.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');

const scope = (name, hit) => ({ name, root: { contains: () => hit }, save: () => {} });

test('保存归属：焦点落在谁的面板就存谁', () => {
  const a = scope('a', false);
  const b = scope('b', true);
  assert.equal(pickSaveScope([a, b], {}, null)?.name, 'b');
});

test('焦点不在任何面板 → 回落到最近聚焦过的那个', () => {
  const a = scope('a', false);
  const b = scope('b', false);
  assert.equal(pickSaveScope([a, b], {}, b)?.name, 'b', '侧栏/弹层里的按键仍存刚才编辑的那页');
});

test('只剩一个面板时（刚打开、还没聚焦过）直接用它', () => {
  const a = scope('a', false);
  assert.equal(pickSaveScope([a], {}, null)?.name, 'a');
});

test('多页签并排且都没聚焦过 → 宁可不存，也不猜着存', () => {
  assert.equal(pickSaveScope([scope('a', false), scope('b', false)], {}, null), null);
});

test('结构钉：全局入口在每个页面吞掉默认行为，并把保存转给面板', () => {
  const src = read('src/web/frontend/modules/save-shortcut.ts');
  assert.match(src, /activeBinding\('panel\.save'\)/, '默认键位来自 keymap');
  assert.match(src, /parseBinding\(getBinding\(\)\)/, '按 keymap 解析保存键位');
  assert.match(src, /e\.preventDefault\(\)/, '浏览器「保存网页」被拦下');
  assert.match(src, /e\.stopPropagation\(\)/, '同一份保存只走一条路（不叠加编辑器 keymap）');
  assert.match(src, /e\.shiftKey.*return/, '「另存为」只吞不存');
  assert.match(src, /SKIP = '\.pp-back, \.md-lightbox'/, '弹层里的按键不存背后那一页');
  assert.match(src, /createComboGate\(\)/, '按住不放的重复按键有闸门');

  const app = read('src/web/frontend/App.tsx');
  assert.match(app, /installSaveShortcut\(\)/, 'App 装一次即覆盖所有页面');

  const task = read('src/web/frontend/page/dir/task.tsx');
  assert.match(task, /useSaveScope\(submit\)/, '任务页把保存职责登记为「保存并同步」');
  const doc = read('src/web/frontend/page/doc/index.tsx');
  assert.match(doc, /useSaveScope\(save\)/, '文档页把保存职责登记为「保存」');
  const compose = read('src/web/frontend/components/md/composer/composer-panel.tsx');
  assert.match(compose, /useSaveScope\(/, '评论/反馈页 Ctrl+S 仍是提交，不是浏览器存网页');

  const hook = read('src/web/frontend/modules/use-save-scope.ts');
  assert.match(hook, /registerSaveScope\(\{ root: el/, '登记时带上根节点（用于焦点归属）');
});
