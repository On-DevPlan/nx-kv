import {
  test,
} from 'node:test';
import assert from 'node:assert/strict';
import {
  Model,
  Actions,
  DockLocation,
} from 'flexlayout-react';
import {
  initialLayoutJson,
  openPanel,
  rightTabsetId,
  applyGlobalAttrs,
  pruneEmptyTabsets,
  pruneBlankChrome,
  pruneBlankTabsets,
  healSidebarLayout,
  openBesideMain,
  closeBesidePanels,
  clearMainPanels,
  findOpenPanel,
} from '../../src/web/frontend/workspace.js';
function loadedModelWithoutRight() {
  const json = initialLayoutJson();
  json.layout.children = json.layout.children.filter((c) => c.id !== 'ts_right');
  return Model.fromJson(json);
}

function rightTabsetOf(model) {
  const id = rightTabsetId(model);
  return id ? model.getNodeById(id) : null;
}

test('ts_right 缺失时首开右栏面板：现建 tabset 并归一（无页签条、宽 16）', () => {
  const model = loadedModelWithoutRight();
  assert.equal(model.getNodeById('ts_right'), undefined, '前置：ts_right 不存在');

  const r = openPanel(model, {
    component: 'progress',
    name: '进程',
    config: { dirKey: 'k1' },
    location: 'right',
  });
  assert.ok(r.tabId, '面板页签已创建');
  assert.equal(r.reused, false);

  const ts = rightTabsetOf(model);
  assert.ok(ts, '右栏 tabset 按内容认回');
  assert.equal(ts.getAttr('enableTabStrip'), true, '页签并存：右栏有页签条');
  assert.equal(ts.getAttr('weight'), 16, '宽度归一');
});

test('首开右栏面板落点不在主区（ts_main）里', () => {
  const model = loadedModelWithoutRight();
  openPanel(model, { component: 'progress', name: '进程', config: {}, location: 'right' });
  const main = model.getNodeById('ts_main');
  const kids = main.getTabNodes ? main.getTabNodes() : [];
  assert.equal(
    kids.some((t) => t.getComponent() === 'progress'),
    false,
    '进程面板不许 dock 进主区'
  );
});

test('再开另一块右栏面板：页签并存（槽位 rail.panel），不再清场', () => {
  const model = loadedModelWithoutRight();
  openPanel(model, { component: 'progress', name: '进程', config: { dirKey: 'k1' }, location: 'right' });
  openPanel(model, { component: 'refs', name: '文档列表', config: {}, location: 'right' });

  const ts = rightTabsetOf(model);
  assert.equal(ts.getAttr('enableTabStrip'), true, '页签并存：右栏有页签条');
  const comps = ts.getTabNodes().map((t) => t.getComponent());
  assert.deepEqual(comps, ['progress', 'refs'], '进程与文档列表共存互切，谁也不清谁');
});

test('applyGlobalAttrs 关闭 popout（浮窗头部原生「弹出到浏览器窗口」按钮的开关）', () => {
  const model = loadedModelWithoutRight();
  applyGlobalAttrs(model);
  // 运行时属性是真相：false == 库默认值，toJson 不写 global（继承解析靠它）
  assert.equal(model.attributes.tabEnablePopout, false, 'tabEnablePopout 必须为 false');
});

// #200：workspace-open-right.test.mjs 合并入本文件
const layoutWithEmptySet = {
  type: 'row',
  children: [
    { type: 'tabset', id: 'ts_a', weight: 50, children: [{ type: 'tab', id: 't1', name: 'A', component: 'welcome' }] },
    { type: 'tabset', id: 'ts_empty', weight: 50, children: [] },
  ],
};

test('pruneEmptyTabsets：剪掉空 tabset 与剪后变空的 row', () => {
  const json = { type: 'row', children: [structuredClone(layoutWithEmptySet)] };
  const out = pruneEmptyTabsets(json);
  assert.equal(out, json); // 就地修改
  assert.equal(json.children.length, 1);
  assert.equal(json.children[0].type, 'row');
  assert.deepEqual(json.children[0].children.map((c) => c.id), ['ts_a']);
});

test('pruneEmptyTabsets：根被剪空返回 null（调用方回退初始布局）', () => {
  const json = { type: 'row', children: [{ type: 'tabset', id: 'ts_x', children: [] }] };
  assert.equal(pruneEmptyTabsets(json), null);
});

test('pruneBlankChrome：剪掉空 border', () => {
  const json = {
    borders: [
      { type: 'border', location: 'left', size: 180, children: [] },
      { type: 'border', location: 'right', size: 180, children: [{ type: 'tab', id: 't', name: 'x', component: 'welcome' }] },
    ],
    layout: structuredClone(layoutWithEmptySet),
  };
  pruneBlankChrome(json);
  assert.equal(json.borders.length, 1);
  assert.equal(json.borders[0].location, 'right');
});

test('pruneBlankChrome：剪掉空浮窗（subLayout）', () => {
  const json = {
    borders: [],
    layout: structuredClone(layoutWithEmptySet),
    subLayouts: {
      keep_me: { type: 'float', layout: { type: 'row', children: [{ type: 'tabset', children: [{ type: 'tab', id: 't2', name: 'B', component: 'welcome' }] }] } },
      empty_float: { type: 'window', layout: { type: 'row', children: [] } },
      empty_tabset_float: { type: 'window', layout: { type: 'row', children: [{ type: 'tabset', id: 'z', children: [] }] } },
    },
  };
  pruneBlankChrome(json);
  assert.deepEqual(Object.keys(json.subLayouts), ['keep_me']);
});

test('pruneBlankChrome：subLayout 全空时连同容器一起移除', () => {
  const json = { borders: [], layout: structuredClone(layoutWithEmptySet), subLayouts: {} };
  pruneBlankChrome(json);
  assert.equal('subLayouts' in json, false);
});

test('pruneBlankChrome：borders / subLayouts 缺省时安全 no-op', () => {
  const json = { layout: structuredClone(layoutWithEmptySet) };
  pruneBlankChrome(json);
  assert.equal('borders' in json, false);
  assert.equal('subLayouts' in json, false);
});

test('pruneBlankTabsets：空模型 / null 安全', () => {
  assert.equal(pruneBlankTabsets(null), 0);
});

// 说明：pruneBlankTabsets 的运行时行为（浮窗路径留下的空 tabset 当场被删）
// 无法在纯 Node 里构造——Model.fromJson 内部会 tidy，空 tabset 在加载时就被库删了，
// 而 float 路径是库 UI 层的内部操作、没有公开 action。该行为由真实浏览器探针覆盖
// （temp/probe-blank4.cjs：float 侧栏后主布局立即无空 tabset、无空白占位）。

test('Actions.deleteTabset：空 tabset 删除后模型里不再有它（库行为护栏，防止升级后静默失效）', () => {
  // fromJson 的 tidy 会先删空 tabset，所以这里用「删光 tab 再 deleteTabset」构造
  const model = Model.fromJson({
    global: {},
    borders: [],
    layout: {
      type: 'row',
      children: [
        { type: 'tabset', id: 'ts_a', weight: 50, children: [{ type: 'tab', id: 't1', name: 'A', component: 'welcome' }] },
        { type: 'tabset', id: 'ts_b', weight: 50, children: [{ type: 'tab', id: 't2', name: 'B', component: 'welcome' }] },
      ],
    },
  });
  model.doAction(Actions.deleteTab('t1'));
  model.doAction(Actions.deleteTabset('ts_a'));
  const ids = [];
  model.visitNodes((n) => { if (n.getType() === 'tabset') ids.push(n.getId()); });
  assert.deepEqual(ids, ['ts_b']);
});

test('openBesideMain：主区右侧并排开页，不清掉左侧；beside 不重复堆', () => {
  const model = Model.fromJson(initialLayoutJson());
  const dock = DockLocation.getByName('center');
  // 主区先放评论页（替换 welcome）
  clearMainPanels(model);
  model.doAction(Actions.addTab(
    { type: 'tab', name: '#35', component: 'page', config: { dirKey: 'k', task: '35' } },
    'ts_main',
    dock,
    -1,
    true
  ));
  const r1 = openBesideMain(model, {
    component: 'page',
    name: '原文 #23',
    config: { dirKey: 'k', task: '23' },
  });
  assert.ok(r1.tabId);
  assert.equal(r1.reused, false);
  const beside = findOpenPanel(model, 'page', { dirKey: 'k', task: '23', beside: true });
  assert.ok(beside, '旁路面板带 beside:true');
  // 左侧评论还在
  assert.ok(findOpenPanel(model, 'page', { dirKey: 'k', task: '35' }));
  // 再开同款 → 复用
  const r2 = openBesideMain(model, {
    component: 'page',
    name: '原文 #23',
    config: { dirKey: 'k', task: '23' },
  });
  assert.equal(r2.reused, true);
  assert.equal(r2.tabId, r1.tabId);
  assert.equal(closeBesidePanels(model), 1);
  assert.equal(findOpenPanel(model, 'page', { dirKey: 'k', task: '23', beside: true }), null);
  assert.ok(findOpenPanel(model, 'page', { dirKey: 'k', task: '35' }), '关旁路不伤主区');
});

test('clearMainPanels：连旁路原文一起清', () => {
  const model = Model.fromJson(initialLayoutJson());
  const dock = DockLocation.getByName('center');
  clearMainPanels(model);
  model.doAction(Actions.addTab(
    { type: 'tab', name: '#35', component: 'page', config: { dirKey: 'k', task: '35' } },
    'ts_main',
    dock,
    -1,
    true
  ));
  openBesideMain(model, {
    component: 'page',
    name: '原文',
    config: { dirKey: 'k', task: '23' },
  });
  const n = clearMainPanels(model);
  assert.ok(n >= 2);
  assert.equal(findOpenPanel(model, 'page', { dirKey: 'k', task: '35' }), null);
  assert.equal(findOpenPanel(model, 'page', { dirKey: 'k', task: '23', beside: true }), null);
});

test('healSidebarLayout：目录与内容混在同一 tabset 时拆回左目录', () => {
  const json = {
    global: {},
    borders: [],
    layout: {
      type: 'row',
      children: [{
        type: 'tabset',
        id: 'ts_mixed',
        weight: 2.5,
        enableTabStrip: false,
        selected: 3,
        children: [
          { type: 'tab', id: 't_sidebar', name: '目录', component: 'sidebar' },
          { type: 'tab', id: 't_page', name: '#8', component: 'page' },
          { type: 'tab', id: 't_ov', name: '总览', component: 'overview' },
          { type: 'tab', id: 't_page2', name: '#4', component: 'page' },
        ],
      }],
    },
  };
  assert.equal(healSidebarLayout(json), true);
  assert.equal(json.layout.children.length, 2);
  const [side, main] = json.layout.children;
  assert.equal(side.id, 'ts_sidebar');
  assert.equal(side.children.length, 1);
  assert.equal(side.children[0].component, 'sidebar');
  assert.equal(side.children[0].enableClose, false);
  // 拆回来的侧栏组也不出页签条（#42：无页签化 + 页签条会压住顶部面包屑）
  assert.equal(side.enableTabStrip, false);
  assert.equal(side.weight, 16);
  assert.equal(main.enableTabStrip, true);
  assert.equal(main.weight, 84);
  assert.deepEqual(main.children.map((c) => c.id), ['t_page', 't_ov', 't_page2']);
  assert.equal(main.selected, 2); // 原 selected=3，拆掉 index0 后变 2
});


test('#318 healSidebarLayout：隐藏档读盘补 minWidth 0，且幂等', () => {
  const mk = (weight, minWidth) => ({
    global: {},
    borders: [],
    layout: {
      type: 'row',
      children: [
        { type: 'tabset', id: 'ts_sidebar', weight, ...(minWidth === undefined ? {} : { minWidth }), enableTabStrip: false, children: [{ type: 'tab', id: 't_sidebar', name: '目录', component: 'sidebar', enableClose: false }] },
        { type: 'tabset', id: 'ts_main', weight: 68, enableTabStrip: false, children: [{ type: 'tab', id: 't1', name: '开始', component: 'welcome' }] },
      ],
    },
  });
  // 存量「关闭档」小值：归隐藏档（W_HIDDEN），并补 minWidth 0（否则库默认 1px 顶出一条缝）
  const json = mk(0.09);
  assert.equal(healSidebarLayout(json), true);
  const side = json.layout.children[0];
  assert.equal(side.weight, 0.01);
  assert.equal(side.minWidth, 0);
  // 幂等：再读一次不再报 changed（toJson 只存差量，不能每次读盘都回写）
  const again = mk(0.01, 0);
  assert.equal(healSidebarLayout(again), false);
  // 展开档手拖宽度（无 minWidth 落盘）：不报 changed、不写 minWidth
  const expanded = mk(12);
  assert.equal(healSidebarLayout(expanded), false);
  assert.equal(expanded.layout.children[0].minWidth, undefined);
});


test('#253 healSidebarLayout：icon 轨读盘钉死 RAIL_PX，展开档清掉残留钳制', () => {
  const mk = (attrs) => ({
    global: {},
    borders: [],
    layout: {
      type: 'row',
      children: [
        { type: 'tabset', id: 'ts_sidebar', enableTabStrip: false, ...attrs, children: [{ type: 'tab', id: 't_sidebar', name: '目录', component: 'sidebar', enableClose: false }] },
        { type: 'tabset', id: 'ts_main', weight: 68, enableTabStrip: false, children: [{ type: 'tab', id: 't1', name: '开始', component: 'welcome' }] },
      ],
    },
  });
  // 存量 icon 轨（只有 weight）：补上 min=max=RAIL_PX，轨道不再被兄弟权重撑宽
  const rail = mk({ weight: 2.5 });
  assert.equal(healSidebarLayout(rail), true);
  const side = rail.layout.children[0];
  assert.equal(side.minWidth, 52);
  assert.equal(side.maxWidth, 52);
  // 幂等：钳制已到位再读不报 changed
  assert.equal(healSidebarLayout(mk({ weight: 2.5, minWidth: 52, maxWidth: 52 })), false);
  // 展开档若留着轨道的 maxWidth（拖宽后没清掉）→ 删掉，否则侧栏被压成一条
  const expanded = mk({ weight: 16, minWidth: 1, maxWidth: 52 });
  assert.equal(healSidebarLayout(expanded), true);
  assert.equal(expanded.layout.children[0].maxWidth, undefined);
  assert.equal(expanded.layout.children[0].minWidth, 1);
  // 幂等：展开档干净时不报 changed
  assert.equal(healSidebarLayout(mk({ weight: 16 })), false);
});
