// #323 侧栏三态一键直达——按钮路径的两两直达契约（拖拽路径 #318 已有）
// 纯函数分档在 side-state.test.mjs；这里锁「哪个宿主给哪个回调、按钮给了才渲染」的接线。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');

test('#323 展开态宿主传 onHide，浮出面板传 onExpand，rail 不经 BrandRow', () => {
  const panel = read('src/web/frontend/components/sidebar/panel.tsx');
  assert.match(panel, /sidebarEl\(\{ onHide: hide \}\)/, '展开态宿主给一键隐藏');
  assert.match(panel, /sidebarEl\(\{ onExpand: expand \}\)/, '浮出面板给一键展开');
  // onCollapse 两处都有（收起回 icon 轨）
  assert.match(panel, /onCollapse=\{collapse\}/);
  // rail 分支自己的两键齐全（#318 既有）：展开 + 隐藏
  assert.match(panel, /onClick=\{expand\}/);
  assert.match(panel, /onClick=\{hide\}/);
});

test('#323 BrandRow：onHide/onExpand 给了才渲染对应按钮（rail 态不渲染多余键）', () => {
  const brand = read('src/web/frontend/components/sidebar/brand-row.tsx');
  assert.match(brand, /p\.onExpand &&/, '展开按钮条件渲染');
  assert.match(brand, /p\.onHide &&/, '隐藏按钮条件渲染');
  assert.match(brand, /title='展开目录'/);
  assert.match(brand, /title='隐藏目录（鼠标移到屏幕左缘可再唤出）'/);
  assert.match(brand, /title='收起目录'/);
});

test('#323 Sidebar props 透传链完整：Sidebar → BrandRow', () => {
  const index = read('src/web/frontend/components/sidebar/index.tsx');
  assert.match(index, /onHide\?: \(\) => void;/);
  assert.match(index, /onExpand\?: \(\) => void;/);
  assert.match(index, /onHide=\{onHide\}/);
  assert.match(index, /onExpand=\{onExpand\}/);
});
