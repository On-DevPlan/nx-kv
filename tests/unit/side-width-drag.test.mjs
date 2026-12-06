// 侧栏宽度拖拽手感（width-drag.ts）——纯函数判定。
//
// 重点钉住两件事：
//   1) 窄窗口（实际宽 < 200）下右移**不能**误触收起（#闪屏根因）；
//   2) 模式切换的死区：边界上来回拖不会反复切模式（切一次 = 目录树重挂 = 闪）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DETENT_BAND_PX,
  MIN_PX,
  REOPEN_PX,
  startWidthDrag,
  stepWidthDrag,
  weightForWidth,
  renderedPx,
  rowAvailablePx,
} from '../../src/web/frontend/components/sidebar/width-drag.js';

/** 起拖于 clientX=0，位移 d 像素。 */
const at = (state, d) => stepWidthDrag(state, 0, d);

// ── 窄窗口：实际宽只有 159px（838px 视口实测）──

test('窄窗口：右移 4px 不再被判成「越线收起」（闪屏根因）', () => {
  const s = startWidthDrag('expanded', 159);
  const step = at(s, 4);
  assert.equal(step.state.mode, 'expanded', '右移不能切到 icon 轨');
  assert.equal(step.phase, 'free');
  assert.equal(step.width, 163, '目标宽 = 实际宽 + 位移');
});

test('窄窗口：连续右移全程停在展开态（不会中途塌陷再弹回）', () => {
  let s = startWidthDrag('expanded', 159);
  for (let d = 1; d <= 60; d++) {
    const step = at(s, d);
    assert.equal(step.state.mode, 'expanded', `位移 ${d}px 时不该切模式`);
    s = step.state;
  }
});

test('窄窗口：下限按实际宽缩放（floor = 实际宽，不是名义 200）', () => {
  const s = startWidthDrag('expanded', 159);
  assert.equal(s.floor, 159);
  assert.equal(s.collapseAt, 159 - DETENT_BAND_PX);
});

test('窄窗口：左拖进吸附带 → 锁死实际宽（不再跳到 200）', () => {
  const s = startWidthDrag('expanded', 159);
  const step = at(s, -10);
  assert.equal(step.state.mode, 'expanded');
  assert.equal(step.phase, 'detent');
  assert.equal(step.width, 159, '锁在起拖时的实际宽');
});

test('窄窗口：越过死区才切 icon 轨', () => {
  const s = startWidthDrag('expanded', 159);
  const step = at(s, -(159 - DETENT_BAND_PX) - 1);
  assert.equal(step.state.mode, 'collapsed');
  assert.equal(step.width, null);
});

// ── 宽窗口：手感与从前一致（下限 200 / 吸附带 166~200）──

test('宽窗口：floor 仍是名义 200，吸附带下缘 166', () => {
  const s = startWidthDrag('expanded', 304);
  assert.equal(s.floor, MIN_PX);
  assert.equal(s.collapseAt, MIN_PX - DETENT_BAND_PX);
});

test('宽窗口：>200 跟手', () => {
  const s = startWidthDrag('expanded', 304);
  const step = at(s, 0);
  assert.equal(step.phase, 'free');
  assert.equal(step.width, 304);
});

test('宽窗口：166~200 吸附带锁死 200', () => {
  const s = startWidthDrag('expanded', 304);
  const step = at(s, -120); // 目标 184
  assert.equal(step.state.mode, 'expanded');
  assert.equal(step.phase, 'detent');
  assert.equal(step.width, MIN_PX);
});

test('宽窗口：<166 切 icon 轨，<24 完全隐藏', () => {
  const s = startWidthDrag('expanded', 304);
  assert.equal(at(s, -140).state.mode, 'collapsed');
  assert.equal(at(s, -290).state.mode, 'hidden');
});

// ── 迟滞：切出去后必须拖回来才回来 ──

test('迟滞：切到 icon 轨后，死区内拖回不重新展开', () => {
  const s = startWidthDrag('expanded', 304);
  const collapsed = at(s, -140); // 目标 164 < 166 → icon 轨
  assert.equal(collapsed.state.mode, 'collapsed');
  // 拖回 164（仍在死区 166~200 之下）→ 保持 icon 轨
  const back = at(collapsed.state, -140 + 2);
  assert.equal(back.state.mode, 'collapsed', '死区内不该弹回展开');
});

test('迟滞：拖过 floor 才重新展开', () => {
  const s = startWidthDrag('expanded', 304);
  const collapsed = at(s, -140); // 目标 164 < 166 → icon 轨
  assert.equal(collapsed.state.mode, 'collapsed');
  // 目标宽 = basePx + 位移：回到 200 需要位移 -(304-200) = -104
  const back = at(collapsed.state, -(304 - MIN_PX) - 1); // 目标 199 < floor
  assert.equal(back.state.mode, 'collapsed');
  const back2 = at(collapsed.state, -(304 - MIN_PX)); // 目标 200 = floor
  assert.equal(back2.state.mode, 'expanded');
});

test('迟滞：来回拖边界不反复切模式（不产生目录树重挂 = 不闪）', () => {
  let s = startWidthDrag('expanded', 304);
  let switches = 0;
  let last = s.mode;
  // 在 166 上下反复横跳 40 次
  for (let i = 0; i < 40; i++) {
    const d = i % 2 === 0 ? -140 : -138; // 目标 164 / 166
    s = at(s, d).state;
    if (s.mode !== last) switches++;
    last = s.mode;
  }
  assert.ok(switches <= 1, `边界横跳只应切一次模式，实际切了 ${switches} 次`);
});

// ── icon 轨起手（rail 空间）──
//
// 轨道的实际宽约 41px（icon 按钮轨），位移从它起算：右拖过 120（REOPEN_PX）
// 才展开——REOPEN_PX 是**目标宽**阈值，不是位移量。

test('icon 轨起手：右拖过 120 才展开', () => {
  const s = startWidthDrag('rail', 41);
  assert.equal(at(s, 10).state.mode, 'collapsed'); // 目标 51 < 120
  const reopened = at(s, 90); // 目标 131 ≥ 120
  assert.equal(reopened.state.mode, 'expanded');
  assert.equal(reopened.width, MIN_PX, '展开至少到下限');
});

test('icon 轨起手：左拖过 24 完全隐藏', () => {
  const s = startWidthDrag('rail', 41);
  assert.equal(at(s, -10).state.mode, 'collapsed'); // 目标 31 ≥ 24
  assert.equal(at(s, -20).state.mode, 'hidden'); // 目标 21 < 24
});

test('icon 轨起手：展开阈值仍是名义 120（与从前一致）', () => {
  assert.equal(REOPEN_PX, 120);
});

// ── px ↔ weight 精确反解（回程不再多帧爬行）──
//
// FlexLayout 按 flex-grow 比例分行内空间：侧栏宽 = A*w/(w+S)。
// 下面用真实实例实测的样本：A≈836（视口 838 减 splitter），S=68（ts_main）。
// 线性换算（w*目标px/当前px）在这些样本上偏差极大——正是回程宽度爬行的根源。

const A = 836;   // 行内可用宽（px）
const S = 68;    // 兄弟 tabset 权重和
const GEOM = { availPx: A, siblingWeight: S };

/** 按 FlexLayout 的分配规则算侧栏渲染宽（旧线性解用它对照） */
const rendered = (w) => (A * w) / (w + S);

test('weightForWidth：从 icon 轨宽度反解到展开宽度，一步命中', () => {
  const target = 200;
  const w = weightForWidth(target, GEOM);
  assert.ok(w !== null, '应能反解');
  assert.ok(Math.abs(renderedPx(w, GEOM) - target) < 0.5, `反解后渲染宽应≈${target}，实得 ${renderedPx(w, GEOM).toFixed(1)}`);
});

test('weightForWidth：连续目标宽都一步命中（不爬行）', () => {
  for (const target of [160, 200, 260, 340, 460]) {
    const w = weightForWidth(target, GEOM);
    assert.ok(w !== null, `目标 ${target} 应能反解`);
    assert.ok(Math.abs(renderedPx(w, GEOM) - target) < 0.5, `目标 ${target} → 实得 ${renderedPx(w, GEOM).toFixed(1)}`);
  }
});

test('weightForWidth：旧线性换算在同样场景下偏差巨大（回归护栏）', () => {
  const railW = 2.5;
  const railPx = rendered(railW);
  const target = 200;
  const linear = (railW * target) / railPx;      // 旧算法：线性比例
  const exact = weightForWidth(target, GEOM);
  assert.ok(exact !== null);
  assert.ok(Math.abs(renderedPx(exact, GEOM) - target) < 0.5, '精确解命中');
  assert.ok(Math.abs(rendered(linear) - target) > 20, '线性解偏差大（说明为什么必须换算法）');
});

test('weightForWidth：反解不出来时返回 null（调用方保持现状）', () => {
  assert.equal(weightForWidth(0, GEOM), null, '目标宽非法');
  assert.equal(weightForWidth(-5, GEOM), null, '目标宽非法');
  assert.equal(weightForWidth(A + 1, GEOM), null, '目标超过整行宽度');
  assert.equal(weightForWidth(200, { availPx: 0, siblingWeight: S }), null, '行内几何未知');
  assert.equal(weightForWidth(200, { availPx: A, siblingWeight: 0 }), null, '没有兄弟可分配');
});

test('renderedPx：与 weightForWidth 互为逆（往返命中）', () => {
  for (const target of [120, 159.3, 200, 304]) {
    const w = weightForWidth(target, GEOM);
    assert.ok(w !== null);
    assert.ok(Math.abs(renderedPx(w, GEOM) - target) < 0.5, `往返 ${target} → ${renderedPx(w, GEOM).toFixed(2)}`);
  }
});

test('renderedPx：与 FlexLayout 的实际分配一致（真实实例样本）', () => {
  // 838px 视口实测：weight 16 → 159.2px；weight 2.5（icon 轨）→ 29.6px
  assert.ok(Math.abs(renderedPx(16, GEOM) - 159.2) < 0.5, `weight 16 → ${renderedPx(16, GEOM).toFixed(1)}`);
  assert.ok(Math.abs(renderedPx(2.5, GEOM) - 29.6) < 0.5, `weight 2.5 → ${renderedPx(2.5, GEOM).toFixed(1)}`);
});

test('rowAvailablePx：由实测宽反推行内可用宽 A', () => {
  const a = rowAvailablePx(159.2, 16, S);
  assert.ok(Math.abs(a - A) < 1, `反解 A=${a.toFixed(1)}`);
  // 反解出来的 A 再正算，应回到实测宽
  assert.ok(Math.abs(renderedPx(16, { availPx: a, siblingWeight: S }) - 159.2) < 0.5);
});

test('rowAvailablePx：非法输入返回 0（调用方据此跳过换算）', () => {
  assert.equal(rowAvailablePx(0, 16, S), 0);
  assert.equal(rowAvailablePx(159.2, 0, S), 0);
});
