// #303 静态守卫：任务预览的触发范围 + 侧栏任务子行的右键删除。
//
// 两个回归都「能跑但体验坏」：
//   1. 预览卡挂在整行 onMouseEnter 上 → 批量勾选时鼠标扫过标题就浮卡，卡片
//      （fixed + z-index:103）压住下一行勾选框，点不中；
//   2. 侧栏展开的任务子行只有左键打开，没有右键菜单，删除要跳回任务页。
// 这里钉住接线口径：预览只由编号/标题小块触发，勾选框立即收卡；子行右键有删除。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(join(root, p), 'utf-8');
const rowSrc = read('src/web/frontend/components/task-panel/task-row.tsx');
const cardSrc = read('src/web/frontend/components/layout/task-hover-card.tsx');
const childSrc = read('src/web/frontend/components/sidebar/task-children.tsx');
const sideSrc = read('src/web/frontend/components/sidebar/index.tsx');
const css = read('src/web/frontend/styles-v2/views.css');

/** 从标记起截一段源码，避免跨组件误命中同类属性。 */
function from(src, marker, length = 700) {
  const at = src.indexOf(marker);
  assert.notEqual(at, -1, `找不到标记 ${marker}`);
  return src.slice(at, at + length);
}

test('任务行容器不再整行起预览表', () => {
  const head = rowSrc.slice(rowSrc.indexOf('      className={rowCls}'), rowSrc.indexOf('{draggable ? ('));
  assert.ok(head.length > 0, '找不到任务行容器');
  assert.ok(!head.includes('onMouseEnter'), '整行 onMouseEnter 会让勾选框也触发预览');
});

test('预览只由编号 / 标题小块触发，勾选框与行尾操作立即收卡', () => {
  const hover = from(rowSrc, 'className="rp-proj-hover"');
  assert.match(hover, /onMouseEnter=\{\(\) => hp\.open\(/, '触发区没有起表');
  assert.match(hover, /onMouseLeave=\{hp\.end\}/, '触发区没有延迟收卡');
  assert.match(from(rowSrc, 'className="rp-proj-pick"'), /onMouseEnter=\{hp\.close\}/, '勾选框没有立即收卡');
  assert.match(from(rowSrc, 'className="rp-proj-ops"'), /onMouseEnter=\{hp\.close\}/, '行尾操作没有立即收卡');
  assert.match(css, /\.rp-proj-hover\s*\{[^}]*display:\s*inline-flex/, '触发区缺布局规则，行内元素会错位');
  assert.match(cardSrc, /WIDE_ROW_OFFSET/, '宽行卡没有右移，会盖住下一行的勾选列');
  assert.match(cardSrc, /below \? clampX\(anchor\.left \+ WIDE_ROW_OFFSET\)/, '右移没有用在「下方」分支');
});

test('侧栏任务子行右键可打开 / 删除，删除走软删 + 撤回', () => {
  assert.match(childSrc, /onContextMenu=\{\(e\) => \{[\s\S]{0,240}hp\.close\(\)/, '右键时没有先关预览卡');
  assert.match(childSrc, /label: '打开任务'/, '右键菜单缺打开任务');
  assert.match(childSrc, /删除此任务（可撤回 \/ 回收站可找回）/, '右键菜单缺删除');
  assert.match(childSrc, /await removeTaskItem\(/, '删除没有走软删接口');
  assert.match(childSrc, /await restoreTaskItem\(/, '撤回没有走恢复接口');
});

test('组 / 仓库两处 TaskChildren 都接了队列定位', () => {
  assert.match(sideSrc, /const taskScopeOf = useCallback\(/, '侧栏没有按对象身份反查队列');
  assert.equal((sideSrc.match(/taskScopeOf=\{taskScopeOf\}/g) || []).length, 2, '组行或仓库行的 TaskChildren 没接 taskScopeOf');
});
