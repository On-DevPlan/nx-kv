// #379：关闭 Ctrl+滚轮缩放时拦住浏览器缩放手势；卸载后放行。
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installPageZoomGuard } from '../../src/web/frontend/modules/page-zoom.js';

let handlers = [];
const realWindow = globalThis.window;

beforeEach(() => {
  handlers = [];
  globalThis.window = {
    addEventListener: (type, fn) => handlers.push({ type, fn }),
    removeEventListener: (type, fn) => { handlers = handlers.filter((h) => !(h.type === type && h.fn === fn)); },
  };
});

afterEach(() => {
  globalThis.window = realWindow;
});

const fire = (type, over = {}) => {
  let prevented = 0;
  const e = {
    ctrlKey: false, metaKey: false, altKey: false,
    preventDefault() { prevented += 1; },
    ...over,
  };
  for (const h of handlers) if (h.type === type) h.fn(e);
  return prevented;
};

test('Ctrl+滚轮被拦下，普通滚轮放行', () => {
  installPageZoomGuard();
  assert.equal(fire('wheel', { ctrlKey: true }), 1);
  assert.equal(fire('wheel', { ctrlKey: false }), 0);
});

test('Ctrl 加/减/0 也被拦下，其他组合放行', () => {
  installPageZoomGuard();
  assert.equal(fire('keydown', { key: '=', ctrlKey: true }), 1);
  assert.equal(fire('keydown', { key: '-', ctrlKey: true }), 1);
  assert.equal(fire('keydown', { key: '0', ctrlKey: true }), 1);
  assert.equal(fire('keydown', { key: '+' }), 0, '裸 + 不拦');
  assert.equal(fire('keydown', { key: 'a', ctrlKey: true }), 0, '其他 Ctrl 组合不拦');
});

test('卸载后不再拦任何手势', () => {
  const off = installPageZoomGuard();
  off();
  assert.equal(fire('wheel', { ctrlKey: true }), 0);
  assert.equal(fire('keydown', { key: '0', ctrlKey: true }), 0);
});
