// 侧栏三态分类（side-state.ts）——weight 分档与落模型属性
import test from 'node:test';
import assert from 'node:assert/strict';
import { W_HIDDEN, W_COLLAPSED, W_EXPANDED, RAIL_PX, classifySideState, sideStateAttrs, normalizeSidebarWeight } from '../../src/web/frontend/components/sidebar/side-state.js';

test('classifySideState: 三档 weight 各归其位', () => {
  assert.equal(classifySideState(W_HIDDEN), 'hidden');
  assert.equal(classifySideState(W_COLLAPSED), 'collapsed');
  assert.equal(classifySideState(W_EXPANDED), 'expanded');
});

test('classifySideState: 阈值边界（<0.5 hidden / <8 collapsed / >=8 expanded）', () => {
  assert.equal(classifySideState(0.1), 'hidden');
  assert.equal(classifySideState(0.49), 'hidden');
  assert.equal(classifySideState(0.5), 'collapsed');
  assert.equal(classifySideState(2), 'collapsed');
  assert.equal(classifySideState(7.99), 'collapsed');
  assert.equal(classifySideState(8), 'expanded');
  assert.equal(classifySideState(84), 'expanded');
});

test('classifySideState: 异常输入按展开处理（找不到 tabset / 手拖出的 0）', () => {
  assert.equal(classifySideState(undefined), 'expanded');
  assert.equal(classifySideState(null), 'expanded');
  assert.equal(classifySideState(0), 'expanded');
  assert.equal(classifySideState(-3), 'expanded');
  assert.equal(classifySideState('abc'), 'expanded');
});

test('classifySideState: 字符串数字也能分档（getWeight 兜底路径）', () => {
  assert.equal(classifySideState('0.01'), 'hidden');
  assert.equal(classifySideState('2.5'), 'collapsed');
  assert.equal(classifySideState('16'), 'expanded');
});

test('sideStateAttrs: 三态落模型的 weight / 页签条开关 / 宽度钳制', () => {
  // 页签条恒关（#42）：#33「无页签化」之后侧栏不该出页签条——
  // 它会压在工作区顶部的面包屑上，路径条既看不见也点不到。
  // minWidth：hidden 要 0 才真的没有宽度（库默认 1px 会顶出一条缝）；展开态回写库默认 1。
  // #253：icon 轨的宽钉死在 RAIL_PX（min=max），不再随行宽 / 兄弟权重漂；其余态删掉 maxWidth（库默认 99999）。
  assert.deepEqual(sideStateAttrs('expanded'), { weight: W_EXPANDED, enableTabStrip: false, minWidth: 1, maxWidth: undefined });
  assert.deepEqual(sideStateAttrs('collapsed'), { weight: W_COLLAPSED, enableTabStrip: false, minWidth: RAIL_PX, maxWidth: RAIL_PX });
  assert.deepEqual(sideStateAttrs('hidden'), { weight: W_HIDDEN, enableTabStrip: false, minWidth: 0, maxWidth: undefined });
});

test('sideStateAttrs: 未知状态按展开兜底', () => {
  assert.deepEqual(sideStateAttrs('whatever'), { weight: W_EXPANDED, enableTabStrip: false, minWidth: 1, maxWidth: undefined });
});

test('#253 icon 轨宽度钉死像素：min=max=RAIL_PX，轨道不再被兄弟权重撑宽', () => {
  const rail = sideStateAttrs('collapsed');
  assert.equal(rail.minWidth, RAIL_PX);
  assert.equal(rail.maxWidth, RAIL_PX);
  assert.ok(RAIL_PX >= 40 && RAIL_PX <= 64, '轨道宽要容得下一列图标按钮');
});

test('闭环：三态各自落模型再读回，分类不变', () => {
  for (const s of ['expanded', 'collapsed', 'hidden']) {
    const attrs = sideStateAttrs(s);
    assert.equal(classifySideState(attrs.weight), s);
  }
});

test('normalizeSidebarWeight: 病态小值分档归一（关闭档存量归隐藏档）', () => {
  assert.equal(normalizeSidebarWeight(0.09), W_HIDDEN);
  assert.equal(normalizeSidebarWeight(1.2), W_COLLAPSED);
  assert.equal(normalizeSidebarWeight(7.99), W_COLLAPSED);
  assert.equal(normalizeSidebarWeight(0), W_EXPANDED);
  assert.equal(normalizeSidebarWeight('abc'), W_EXPANDED);
});

test('normalizeSidebarWeight: 展开档手拖宽度原样保留（不吸回缺省 16）', () => {
  assert.equal(normalizeSidebarWeight(12), 12);
  assert.equal(normalizeSidebarWeight(30), 30);
  assert.equal(normalizeSidebarWeight(W_HIDDEN), W_HIDDEN);
  assert.equal(normalizeSidebarWeight(W_COLLAPSED), W_COLLAPSED);
  assert.equal(normalizeSidebarWeight(W_EXPANDED), W_EXPANDED);
});
