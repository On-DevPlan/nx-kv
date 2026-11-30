// 浮窗权威矩形（workspace/float-rect.ts）—— 纯数据层：登记 / 判定被动画缩小的副本 / 剪枝
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  floatRectOf,
  forgetFloatRect,
  isScaledCopy,
  pruneFloatRects,
  rememberFloatRect,
  rememberFloatRects,
  resetFloatRects,
} from '../../src/web/frontend/workspace/float-rect.js';

const R = (x, y, width, height) => ({ x, y, width, height });

test('rememberFloatRect / floatRectOf：登记的是副本，外部改动不污染登记表', () => {
  resetFloatRects();
  const r = R(10, 20, 100, 200);
  rememberFloatRect('a', r);
  r.width = 999;
  assert.deepEqual(floatRectOf('a'), R(10, 20, 100, 200));
  const got = floatRectOf('a');
  got.width = 0;
  assert.equal(floatRectOf('a').width, 100);
  assert.equal(floatRectOf('missing'), null);
});

test('isScaledCopy：等比 0.6 倍（入场动画量歪的形态）判为真', () => {
  // 实测：1295×840 被 scale(0.685) 量成 887×575；二次刷新再乘 0.6 变 532×345
  assert.equal(isScaledCopy(R(0, 0, 1295, 840), R(0, 0, 887, 575)), true);
  assert.equal(isScaledCopy(R(0, 0, 888, 576), R(0, 0, 532, 345)), true);
  assert.equal(isScaledCopy(R(0, 0, 1000, 600), R(0, 0, 550, 330)), true, '0.55 倍仍算动画形态');
});

test('isScaledCopy：等比放大 / 用户拖拽改的比例 / 退化值都判为假', () => {
  const auth = R(0, 0, 1000, 600);
  assert.equal(isScaledCopy(auth, R(0, 0, 1500, 900)), false, '放大不是动画形态');
  assert.equal(isScaledCopy(auth, R(0, 0, 800, 600)), false, '只改宽（横纵比不一致）');
  assert.equal(isScaledCopy(auth, R(0, 0, 400, 240)), false, '0.4 倍比动画起点还小，按用户缩放处理');
  assert.equal(isScaledCopy(auth, R(0, 0, 960, 576)), false, '0.96 倍在阈值上限之外');
  assert.equal(isScaledCopy(R(0, 0, 0, 600), R(0, 0, 0, 600)), false, '零宽不当缩小');
});

test('pruneFloatRects：只留还活着的浮窗', () => {
  resetFloatRects();
  rememberFloatRect('a', R(0, 0, 10, 10));
  rememberFloatRect('b', R(0, 0, 10, 10));
  rememberFloatRect('c', R(0, 0, 10, 10));
  pruneFloatRects(['a', 'c']);
  assert.ok(floatRectOf('a') && floatRectOf('c'));
  assert.equal(floatRectOf('b'), null);
});

test('forgetFloatRect：单条失效（用过即弃，避免二次覆盖用户拖拽）', () => {
  resetFloatRects();
  rememberFloatRect('a', R(0, 0, 10, 10));
  forgetFloatRect('a');
  assert.equal(floatRectOf('a'), null);
});

test('rememberFloatRects：只登记浮窗，跳过主布局与非 float 子布局', () => {
  resetFloatRects();
  const layouts = new Map([
    ['main', { isMainLayout: () => true, getType: () => 'float', getRect: () => R(0, 0, 1, 1) }],
    ['popout', { isMainLayout: () => false, getType: () => 'window', getRect: () => R(0, 0, 2, 2) }],
    ['float1', { isMainLayout: () => false, getType: () => 'float', getRect: () => R(5, 6, 700, 800) }],
  ]);
  rememberFloatRects({ getLayouts: () => layouts });
  assert.deepEqual(floatRectOf('float1'), R(5, 6, 700, 800));
  assert.equal(floatRectOf('main'), null);
  assert.equal(floatRectOf('popout'), null);
});

test('rememberFloatRects：不认 getLayouts 的实现直接跳过（老运行时兜底）', () => {
  resetFloatRects();
  assert.doesNotThrow(() => rememberFloatRects({}));
  assert.equal(floatRectOf('x'), null);
});
