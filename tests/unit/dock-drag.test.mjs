// 底部抽屉高度拖拽（dock-drag.ts）——纯函数判定。
//
// 钉住三件事：
//   1) 满高上限 = 宿主高（不是原来写死的 62%）；
//   2) 距满高 SNAP_BAND_PX 以内刚性吸附到满高；
//   3) 已吸附后要拖出 SNAP_EXIT_PX 才回落（防阈值上横跳 = 高度闪）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOCK_MIN,
  SNAP_BAND_PX,
  SNAP_EXIT_PX,
  startDockDrag,
  stepDockDrag,
} from '../../src/web/frontend/page/dir/dock-drag.js';

const MAX = 800;
/** 起拖于 clientY=0，向上拖 d 像素（正数 = 变高）。 */
const up = (state, d) => stepDockDrag(state, 0, -d);

test('起拖：高度与满高都夹进 [DOCK_MIN, maxH]', () => {
  const s = startDockDrag(300, MAX);
  assert.equal(s.baseH, 300);
  assert.equal(s.maxH, MAX);
  assert.equal(s.snapped, false);

  const tiny = startDockDrag(10, MAX);
  assert.equal(tiny.baseH, DOCK_MIN, '存的高度比最小还小 → 抬到最小');

  const over = startDockDrag(2000, MAX);
  assert.equal(over.baseH, MAX, '存的高度超过满高 → 压回满高');
  assert.equal(over.snapped, true, '本来就在满高 → 视为已吸附');
});

test('宿主比最小高还矮：满高取 DOCK_MIN，不返回负数', () => {
  const s = startDockDrag(50, 40);
  assert.equal(s.maxH, DOCK_MIN);
  assert.equal(s.baseH, DOCK_MIN);
});

test('跟手段：向上拖变高、向下拖到最小为止', () => {
  const s = startDockDrag(300, MAX);
  assert.equal(up(s, 100).height, 400);
  assert.equal(up(s, 100).phase, 'free');

  const low = stepDockDrag(s, 0, 400); // 向下拖 400
  assert.equal(low.height, DOCK_MIN);
  assert.equal(low.state.snapped, false);
});

test('吸附带：距满高 SNAP_BAND_PX 以内 → 刚性锁满高', () => {
  const s = startDockDrag(300, MAX);
  const justOutside = up(s, MAX - DOCK_MIN - 0); // 目标 = MAX
  assert.equal(justOutside.height, MAX);
  assert.equal(justOutside.state.snapped, true);

  const band = up(s, MAX - SNAP_BAND_PX - 300); // 目标刚好 = MAX - SNAP_BAND_PX
  assert.equal(band.height, MAX, '落在吸附带边界也锁满高');
  assert.equal(band.phase, 'snap');

  const below = up(s, MAX - SNAP_BAND_PX - 301); // 目标 = MAX - SNAP_BAND_PX - 1
  assert.equal(below.height, MAX - SNAP_BAND_PX - 1, '吸附带之外照常跟手');
  assert.equal(below.state.snapped, false);
});

test('迟滞：已吸附后小幅下拖仍停在满高，拖出死区才回落', () => {
  // 指针从 0 拖到 -MAX（目标 1100）→ 吸附。后续坐标都从同一个起拖点算（不重锚）。
  const snapped = up(startDockDrag(300, MAX), MAX);
  assert.equal(snapped.state.snapped, true);
  assert.equal(snapped.height, MAX);

  // 目标 = MAX - 79 = 721（仍 > 死区线 720）→ clientY = -(721 - 300) = -421
  const wiggle = stepDockDrag(snapped.state, 0, -(MAX - 79 - 300));
  assert.equal(wiggle.height, MAX, '死区内锁满高');
  assert.equal(wiggle.phase, 'full');
  assert.equal(wiggle.state.snapped, true);

  // 目标 = MAX - SNAP_EXIT_PX = 720 → clientY = -(720 - 300) = -420
  const exit = stepDockDrag(snapped.state, 0, -((MAX - SNAP_EXIT_PX) - 300));
  assert.equal(exit.state.snapped, false);
  assert.equal(exit.height, MAX - SNAP_EXIT_PX, '越线即回落到指针位置');
  assert.equal(exit.phase, 'free');
});

test('迟滞：死区边界来回不反复切吸附态', () => {
  let s = up(startDockDrag(300, MAX), MAX).state; // 已吸附（指针在 -800）
  let switches = 0;
  let last = s.snapped;
  // 目标 = MAX - SNAP_EXIT（720）两侧各 1px 横跳：clientY -421 / -419
  const exitY = -((MAX - SNAP_EXIT_PX) - 300);
  const hi = exitY - 1; // 目标 721
  const lo = exitY + 1; // 目标 719
  for (let i = 0; i < 40; i += 1) {
    const step = stepDockDrag(s, 0, i % 2 === 0 ? lo : hi);
    s = step.state;
    if (s.snapped !== last) switches += 1;
    last = s.snapped;
  }
  // 第一次横跳退出吸附；之后两个位置都低于吸附带（MAX-56），不会来回翻。
  assert.ok(switches <= 1, `边界横跳只应切换一次，实际 ${switches} 次`);
});

test('超过满高：连续上拖不会超过 maxH', () => {
  const s = startDockDrag(300, MAX);
  assert.equal(up(s, MAX * 3).height, MAX);
});
