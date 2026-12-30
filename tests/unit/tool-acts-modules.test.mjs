import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultLayout,
  inMoreOf,
  layoutScopeOf,
  modulesOf,
  normalizeLayout,
  onBarOf,
  setVisible,
  moveItem,
} from '../../src/web/frontend/components/tool-acts/modules.js';
import { moveModule, nudgeModule, setFlag } from '../../src/web/frontend/components/tool-acts/dnd.js';

test('dir default: bar has new/import/progress/orch/plan/more; refs/getloop/trash in more (#126 草稿 + #161 tpl 并入新建钮箭头 + #165 getloop 收进更多 + #208 回收站)', () => {
  const layout = defaultLayout('dir');
  const bar = layout.filter((x) => onBarOf('dir', x)).map((x) => x.id);
  const more = layout.filter((x) => inMoreOf('dir', x)).map((x) => x.id);
  assert.deepEqual(bar, ['new', 'import', 'progress', 'orch', 'plan', 'more']);
  assert.deepEqual(more, ['refs', 'getloop', 'trash']);
  // 旧布局里存过的 tpl id 会被 normalizeLayout 丢掉（未知模块）
  const norm = normalizeLayout('dir', [...layout, { id: 'tpl', visible: true }]);
  assert.ok(!norm.some((x) => x.id === 'tpl'));
});

test('group default: bar has new/import/progress/addMember/orch/plan/more; refs + getloop in more', () => {
  const layout = defaultLayout('group');
  const bar = layout.filter((x) => onBarOf('group', x)).map((x) => x.id);
  const more = layout.filter((x) => inMoreOf('group', x)).map((x) => x.id);
  // #251：与 dir 页同一套工具区（任务页模板统一接管 new/import/plan），
  // 组页只多一颗「添加成员」
  assert.deepEqual(bar, ['new', 'import', 'progress', 'addMember', 'orch', 'plan', 'more']);
  // #180：去掉了「已删除任务」入口；#250：getloop 进更多（组粒度先选成员项目再开配置弹窗）
  assert.deepEqual(more, ['refs', 'getloop', 'trash']);
  // 老布局里没有 getloop → normalizeLayout 自动补上（否则老用户看不到入口）。
  // #208：补回项排在**尾部**（输入里已有的 trash 不会被重排）→ 序是 refs,trash,getloop。
  const norm = normalizeLayout('group', layout.filter((x) => x.id !== 'getloop'));
  assert.deepEqual(norm.filter((x) => inMoreOf('group', x)).map((x) => x.id), ['refs', 'trash', 'getloop']);
});

test('task default: bar has new/submit/more; secondary actions in more', () => {
  const layout = defaultLayout('task');
  const bar = layout.filter((x) => onBarOf('task', x)).map((x) => x.id);
  const more = layout.filter((x) => inMoreOf('task', x)).map((x) => x.id);
  assert.deepEqual(bar, ['new', 'submit', 'more']);
  assert.ok(more.includes('prog'));
  assert.ok(more.includes('preview'));
  assert.ok(more.includes('delete'));
  assert.equal(more.includes('new'), false);
});

test('task: promote prog to bar; hide leaves more', () => {
  let layout = defaultLayout('task');
  layout = setVisible(layout, 'prog', true, 'task');
  assert.equal(onBarOf('task', layout.find((x) => x.id === 'prog')), true);
  assert.equal(inMoreOf('task', layout.find((x) => x.id === 'prog')), false);
  layout = setVisible(layout, 'prog', false, 'task');
  assert.equal(inMoreOf('task', layout.find((x) => x.id === 'prog')), true);
});

test('doc default: bar has save/more; mode/rename/delete/list in more', () => {
  const layout = defaultLayout('doc');
  const bar = layout.filter((x) => onBarOf('doc', x)).map((x) => x.id);
  const more = layout.filter((x) => inMoreOf('doc', x)).map((x) => x.id);
  assert.deepEqual(bar, ['save', 'more']);
  assert.deepEqual(more, ['mode', 'rename', 'delete', 'list']);
});

test('hide bar item → appears in more; show more item → appears on bar', () => {
  let layout = defaultLayout('dir');
  layout = setVisible(layout, 'progress', false, 'dir');
  assert.equal(onBarOf('dir', layout.find((x) => x.id === 'progress')), false);
  assert.equal(inMoreOf('dir', layout.find((x) => x.id === 'progress')), true);

  layout = setVisible(layout, 'refs', true, 'dir');
  assert.equal(onBarOf('dir', layout.find((x) => x.id === 'refs')), true);
  assert.equal(inMoreOf('dir', layout.find((x) => x.id === 'refs')), false);
});

test('noHide cannot be hidden; normalize appends unknown-missing modules', () => {
  let layout = setVisible(defaultLayout('dir'), 'new', false, 'dir');
  assert.equal(onBarOf('dir', layout.find((x) => x.id === 'new')), true);
  layout = normalizeLayout('dir', [{ id: 'tpl', visible: true }]);
  assert.ok(layout.some((x) => x.id === 'new'));
  assert.ok(layout.some((x) => x.id === 'more'));
});

test('moveItem swaps neighbors', () => {
  const layout = defaultLayout('group');
  const next = moveItem(layout, 'progress', 1);
  const i = next.findIndex((x) => x.id === 'progress');
  assert.equal(next[i - 1].id, 'addMember');
});

test('moveModule inserts before/after anchor and can promote from more', () => {
  let layout = defaultLayout('dir');
  layout = setFlag(layout, 'refs', { visible: false });
  layout = moveModule('dir', layout, { id: 'refs', anchorId: 'import', after: false, visible: true });
  const ids = layout.map((x) => x.id);
  assert.ok(ids.indexOf('refs') < ids.indexOf('import'));
  assert.equal(onBarOf('dir', layout.find((x) => x.id === 'refs')), true);
});

test('nudgeModule moves within bar segment', () => {
  const layout = defaultLayout('group');
  const next = nudgeModule('group', layout, 'progress', 1);
  const bar = next.filter((x) => onBarOf('group', x)).map((x) => x.id);
  const i = bar.indexOf('progress');
  assert.equal(bar[i - 1], 'addMember');
});

test('repos default (#147 + #199): bar has add/queues/more; boards/refs/transfer in more', () => {
  const layout = defaultLayout('repos');
  const bar = layout.filter((x) => onBarOf('repos', x)).map((x) => x.id);
  const more = layout.filter((x) => inMoreOf('repos', x)).map((x) => x.id);
  assert.deepEqual(bar, ['add', 'queues', 'more']);
  assert.deepEqual(more, ['boards', 'refs', 'transfer']);
  // 主按钮不可收起（noHide），显式藏也藏不掉
  const forced = setVisible(layout, 'add', false, 'repos');
  assert.equal(onBarOf('repos', forced.find((x) => x.id === 'add')), true);
});

test('repos-row default (#383): 编辑/打开/⋯ 固定位上栏；删除降级进「⋯」和 remote/unbind 同列', () => {
  const layout = defaultLayout('repos-row');
  const bar = layout.filter((x) => onBarOf('repos-row', x)).map((x) => x.id);
  const more = layout.filter((x) => inMoreOf('repos-row', x)).map((x) => x.id);
  assert.deepEqual(bar, ['edit', 'open', 'more']);
  assert.deepEqual(more, ['remote', 'unbind', 'del']);
  // 固定位不可隐藏
  const hideEdit = setVisible(layout, 'edit', false, 'repos-row');
  assert.equal(onBarOf('repos-row', hideEdit.find((x) => x.id === 'edit')), true);
  // 「打开」默认上栏，但可自定义显隐：取消勾选 → 收进「⋯」，再勾上 → 回栏
  const hideOpen = setVisible(layout, 'open', false, 'repos-row');
  assert.equal(onBarOf('repos-row', hideOpen.find((x) => x.id === 'open')), false);
  assert.equal(inMoreOf('repos-row', hideOpen.find((x) => x.id === 'open')), true);
  const showOpen = setVisible(hideOpen, 'open', true, 'repos-row');
  assert.equal(onBarOf('repos-row', showOpen.find((x) => x.id === 'open')), true);
  // 删除锁在「更多」：提不上栏；老布局里存过 visible:true 也被 normalizeLayout 纠正回 false
  const showDel = setVisible(layout, 'del', true, 'repos-row');
  assert.equal(onBarOf('repos-row', showDel.find((x) => x.id === 'del')), false);
  assert.equal(inMoreOf('repos-row', showDel.find((x) => x.id === 'del')), true);
  const old = layout.map((x) => (x.id === 'del' ? { ...x, visible: true } : x.id === 'edit' ? { ...x, visible: false } : x));
  const fixed = normalizeLayout('repos-row', old);
  assert.equal(onBarOf('repos-row', fixed.find((x) => x.id === 'del')), false);
  assert.equal(onBarOf('repos-row', fixed.find((x) => x.id === 'edit')), true);
});

test('repos: hide transfer → it lands in more menu; restore puts it back on bar', () => {
  let layout = setVisible(defaultLayout('repos'), 'transfer', false, 'repos');
  assert.equal(inMoreOf('repos', layout.find((x) => x.id === 'transfer')), true);
  layout = setVisible(layout, 'transfer', true, 'repos');
  assert.equal(onBarOf('repos', layout.find((x) => x.id === 'transfer')), true);
});

// ---- #216：工具栏统一管理 ----

test('dir / group 主题页共用一份布局（topic 作用域）', () => {
  assert.equal(layoutScopeOf('dir'), 'topic');
  assert.equal(layoutScopeOf('group'), 'topic');
  // 并集表：同一份默认布局，两边逐项一致（含组页独有的 addMember 也存着）
  assert.deepEqual(defaultLayout('dir'), defaultLayout('group'));
  assert.equal(defaultLayout('dir').some((x) => x.id === 'addMember'), true);
});

test('topic 共享配置：组页独有的 addMember 只在组页渲染，不污染 repo 页', () => {
  const shared = defaultLayout('dir');
  assert.equal(shared.some((x) => x.id === 'addMember' && onBarOf('dir', x)), false);
  assert.equal(shared.some((x) => x.id === 'addMember' && inMoreOf('dir', x)), false);
  assert.equal(shared.some((x) => x.id === 'addMember' && onBarOf('group', x)), true);
  // 组页用 repo 页存下来的布局 → 进程仍在栏上（#216 的原始投诉就是组页少了它）
  const fromDir = normalizeLayout('group', shared);
  assert.ok(fromDir.filter((x) => onBarOf('group', x)).some((x) => x.id === 'progress'));
});

test('repo 页隐藏某项后，组页的「更多」与栏同步变化', () => {
  const hidden = setVisible(defaultLayout('dir'), 'orch', false, 'dir');
  const asGroup = normalizeLayout('group', hidden);
  assert.equal(inMoreOf('group', asGroup.find((x) => x.id === 'orch')), true);
  assert.equal(inMoreOf('dir', hidden.find((x) => x.id === 'orch')), true);
});

test('开发仓库行 / 参考仓库行共用一份布局（repos-row 作用域）', () => {
  assert.equal(layoutScopeOf('repos-row-ref'), 'repos-row');
  assert.deepEqual(defaultLayout('repos-row'), defaultLayout('repos-row-ref'));
  // 开发仓库行（#383）：固定位 编辑/打开/⋯ 上栏；对齐 remote + 移出本组 + 删除进「更多」
  const devBar = defaultLayout('repos-row').filter((x) => onBarOf('repos-row', x)).map((x) => x.id);
  const devMore = defaultLayout('repos-row').filter((x) => inMoreOf('repos-row', x)).map((x) => x.id);
  assert.deepEqual(devBar, ['edit', 'open', 'more']);
  assert.deepEqual(devMore, ['remote', 'unbind', 'del']);
  // 参考仓库行：同步 + 固定位 编辑/打开/⋯ 上栏；「绑定…」「移出本组」「删除」收进「更多」
  const refBar = defaultLayout('repos-row-ref').filter((x) => onBarOf('repos-row-ref', x)).map((x) => x.id);
  const refMore = defaultLayout('repos-row-ref').filter((x) => inMoreOf('repos-row-ref', x)).map((x) => x.id);
  assert.deepEqual(refBar, ['sync', 'edit', 'open', 'more']);
  assert.deepEqual(refMore, ['bind', 'unbind', 'del']);
  // 同一份配置：在参考仓库行把「移出本组」提上栏，开发仓库行同步生效
  const shown = setVisible(defaultLayout('repos-row-ref'), 'unbind', true, 'repos-row-ref');
  assert.equal(onBarOf('repos-row', normalizeLayout('repos-row', shown).find((x) => x.id === 'unbind')), true);
});

// #375：组视图的「移出本组」收进行内「更多」——默认在更多、两种行都有、老布局自动补上
test('repos-row unbind（移出本组）：默认进更多，开发/参考行都有，老布局 normalize 自动补', () => {
  for (const kind of ['repos-row', 'repos-row-ref']) {
    const more = defaultLayout(kind).filter((x) => inMoreOf(kind, x)).map((x) => x.id);
    assert.ok(more.includes('unbind'), `${kind} 的「更多」里要有移出本组`);
    assert.equal(onBarOf(kind, { id: 'unbind' }), false, '默认不占工具栏');
    // 老用户存过的布局没有 unbind → normalizeLayout 补上（否则组视图看不到入口）
    const stripped = defaultLayout(kind).filter((x) => x.id !== 'unbind');
    assert.ok(normalizeLayout(kind, stripped).some((x) => x.id === 'unbind'), '老布局要补出 unbind');
    // 编排自由：可拖上栏
    const pinned = setVisible(defaultLayout(kind), 'unbind', true, kind);
    assert.equal(onBarOf(kind, pinned.find((x) => x.id === 'unbind')), true);
  }
});

// #131：任务页「更多」里必须能切 plan 态——用户在任务详情页就该有入口，
// 不必回目录页去勾选。（dir 页的「草稿」批量入口是另一条路。）
test('task 更多里有 plan 项（转草稿 / 转回待领取）', () => {
  const layout = defaultLayout('task');
  const more = layout.filter((x) => inMoreOf('task', x)).map((x) => x.id);
  assert.ok(more.includes('plan'), 'plan 必须默认进「更多」菜单');
  assert.ok(!onBarOf('task', { id: 'plan' }), 'plan 不占工具栏主位');

  // 老布局里没有 plan → normalizeLayout 要补上（否则老用户看不到入口）
  const norm = normalizeLayout('task', layout.filter((x) => x.id !== 'plan'));
  assert.ok(norm.some((x) => x.id === 'plan'), '老布局要自动补出 plan 项');
  assert.equal(norm.filter((x) => x.id === 'plan').length, 1, '只补一项，不重复');

  // 与「标为完成」同组（task 组），排在 fork 之后
  const mods = modulesOf('task');
  const plan = mods.find((m) => m.id === 'plan');
  assert.equal(plan.menuGroup, 'task');
  assert.equal(plan.section, 'more');
});

// ---- 插件动作并入模块表（toolbar 生命周期点） ----
//
// 插件动作与宿主模块同一张表：能被编排（上栏 / 收进更多 / 排序），
// 插件停用后残留 id 要被安全丢掉，取回前不能把用户的编排抹掉。
test('插件动作并入模块表：默认进「更多」，可拖上工具栏；dir/group 共用 topic 作用域', async () => {
  const {
    setPluginModules,
    resetPluginModules,
    pluginModulesLoaded,
  } = await import('../../src/web/frontend/components/tool-acts/modules.js');
  try {
    setPluginModules({
      topic: [{ id: 'ade:claim', label: '领取任务', icon: 'refresh', section: 'more', pluginId: 'ade', pluginName: 'ADE' }],
      task: [],
    });
    assert.equal(pluginModulesLoaded(), true);

    const layout = defaultLayout('dir');
    const more = layout.filter((x) => inMoreOf('dir', x)).map((x) => x.id);
    assert.ok(more.includes('ade:claim'), '插件动作默认收在「更多」菜单里');
    assert.equal(onBarOf('dir', layout.find((x) => x.id === 'ade:claim')), false, '默认不占工具栏');
    // dir 与 group 共用 topic 作用域 → 两边都能看到
    assert.ok(
      defaultLayout('group').filter((x) => inMoreOf('group', x)).map((x) => x.id).includes('ade:claim'),
      '组页同样能看到（共用 topic 作用域）',
    );
    // task 作用域没并入 → 任务页看不到
    assert.equal(
      defaultLayout('task').some((x) => x.id === 'ade:claim'),
      false,
      'task 作用域未声明 → 任务页不出现',
    );
    // 编排：能拖上工具栏
    const pinned = setVisible(layout, 'ade:claim', true, 'dir');
    assert.equal(onBarOf('dir', pinned.find((x) => x.id === 'ade:claim')), true, '可被 pin 到工具栏');
    assert.equal(inMoreOf('dir', pinned.find((x) => x.id === 'ade:claim')), false, '上栏后不再进「更多」');
  } finally {
    resetPluginModules();
  }
});

test('插件动作：取回前保留编排里的插件 id（不抹掉用户配置），取回后失效 id 被丢掉', async () => {
  const {
    setPluginModules,
    resetPluginModules,
    normalizeLayout,
    pluginModulesLoaded,
  } = await import('../../src/web/frontend/components/tool-acts/modules.js');
  try {
    // 还没取回（插件清单在路上）：编排里的插件 id 先留着
    resetPluginModules();
    assert.equal(pluginModulesLoaded(), false);
    const kept = normalizeLayout('dir', [{ id: 'ade:claim', visible: true }]);
    assert.ok(kept.some((x) => x.id === 'ade:claim'), '取回前先留着，别把用户的编排抹了');

    // 取回后：插件已停用 → 残留 id 被安全丢掉（不留点了没反应的空项）
    setPluginModules({ topic: [], task: [] });
    const dropped = normalizeLayout('dir', [{ id: 'ade:claim', visible: true }]);
    assert.equal(dropped.some((x) => x.id === 'ade:claim'), false, '插件停用后残留 id 被丢掉');
  } finally {
    resetPluginModules();
  }
});
