// 回车/点击落点的源码级护栏：这些行为只有在真实浏览器里才看得出来，
// 单测抓不到；这里只钉住「别把关键分叉改掉」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');

test('块内 Ctrl/Cmd+S、Ctrl/Cmd+F 必须放给 PM（stopEvent 只拦其余按键）', () => {
  const raw = read('src/web/frontend/components/md/editor/raw-block-view.ts');
  // PM 的 eventBelongsToView 会用 stopEvent 把块内所有事件整体拦掉；
  // 若 keydown 一律返回 true，块内保存/查找会静默失效。
  assert.match(raw, /event\.type === 'keydown'/);
  assert.match(raw, /\^\[sf\]\$|\[sf\]/);
  // 源码编辑态同样不能 stopPropagation 掉这两个组合键
  assert.match(raw, /不能在这里 stopPropagation/);
});

test('回车语义：引用末行出块、空项退出列表、续行光标落新行', () => {
  const raw = read('src/web/frontend/components/md/editor/raw-block-view.ts');
  assert.match(raw, /cur\.kind === 'quote' && i === this\.rows\.length - 1/);
  assert.match(raw, /this\.exitToParagraph\(false\)/);
  assert.match(raw, /this\.exitToParagraph\(true\)/);
  // 续行后光标必须落在 i+1，否则字会并进上一行
  assert.match(raw, /this\.bodies\[i \+ 1\]/);
  assert.doesNotMatch(raw, /bodies\[i < this\.bodies\.length \? i :/);
});

test('源码编辑态：末行回车出块（新行不能并进代码块/引用块）', () => {
  const raw = read('src/web/frontend/components/md/editor/raw-block-view.ts');
  // 末尾回车走 finish(true) -> caretAfterBlock；行中回车才是块内加行
  assert.match(raw, /this\.caretAtEnd\(\)/);
  assert.match(raw, /private caretAtEnd\(\)/);
  assert.match(raw, /!event\.shiftKey && !event\.isComposing && this\.caretAtEnd\(\)/);
  // 尾部判定要把候选词确认（IME composing）排除，否则中文回车会误出块
  assert.match(raw, /isComposing/);
});

test('点击图片/代码块改写落点：图片选中块，其余建段落后聚焦', () => {
  const ops = read('src/web/frontend/components/md/editor/block-ops.ts');
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  assert.match(ops, /export function redirectRawBlockClick/);
  assert.match(ops, /handleClick: \(view, pos, event\) => redirectRawBlockClick/);
  assert.match(ops, /function caretAfterNode/);
  // 点图片选中块（退格/Delete 可删），否则图片永远选不中
  assert.match(ops, /NodeSelection\.create/);
  assert.match(ops, /\.mdw-pm-raw-render img/);
  // 兜底块（非列表/引用）内部是 dead 区，进入即改写
  assert.match(ops, /isInlineRawSyntax/);
  assert.match(editor, /rawBlockSettlePlugin\(\)/);
});

test('原子块贴边删除已绑定 Backspace/Delete，且双击图片可进源码态', () => {
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  const ops = read('src/web/frontend/components/md/editor/block-ops.ts');
  const raw = read('src/web/frontend/components/md/editor/raw-block-view.ts');
  assert.match(editor, /\.\.\.rawBlockKeymap\(\)/);
  assert.match(ops, /Backspace: deleteAdjacentRawBlock\('back'\)/);
  assert.match(ops, /Delete: deleteAdjacentRawBlock\('forward'\)/);
  // 图片双击必须能进源码编辑（原先被 a,img 一并排除）
  assert.match(raw, /t\.closest\('a'\)/);
  assert.doesNotMatch(raw, /t\.closest\('a,img'\)/);
});
