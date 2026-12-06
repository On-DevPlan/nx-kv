// #314 自定义侧边栏：sfoot 条目模型的纯函数验证（上移至选项卡 / 移回底部 / 排序 / 默认序）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FOOT_CUSTOMIZE, FOOT_REPOS, buildFootItems, demoteToFoot, footItemId,
  isFootActive, orderFoot, promoteToTab, reorderIds, splitFoot,
} from '../../src/web/frontend/components/sidebar/foot-model.js';

const plugins = [
  { pluginId: 'p1', entry: { id: 'e1', page: 'home', label: '插件首页' }, title: '插件首页', icon: 'list' },
  { pluginId: 'p2', entry: { id: 'e2', page: 'board', label: '看板' }, title: '看板', icon: '' },
];

test('默认序：插件条目 → 仓库管理 → 自定义侧边栏', () => {
  const items = buildFootItems(plugins);
  assert.deepEqual(items.map((i) => i.id), [footItemId('p1', 'home'), footItemId('p2', 'board'), FOOT_REPOS, FOOT_CUSTOMIZE]);
  assert.equal(items[0].hash, '#/plugin/p1/home');
  assert.equal(items[2].hash, '#/repos');
  assert.equal(items[3].hash, undefined, '开关项不导航');
  assert.equal(items[1].icon, 'list', '插件没给 icon 时回退 list');
});

test('footOrder 决定显示序；未登记的新条目按默认序追加', () => {
  const items = buildFootItems(plugins);
  const ordered = orderFoot(items, [FOOT_CUSTOMIZE, FOOT_REPOS]);
  assert.deepEqual(ordered.map((i) => i.id).slice(0, 2), [FOOT_CUSTOMIZE, FOOT_REPOS]);
  assert.deepEqual(ordered.map((i) => i.id).slice(2), [footItemId('p1', 'home'), footItemId('p2', 'board')]);
  // 脏 id（插件被禁用）直接丢弃，不会卡位
  assert.deepEqual(orderFoot(items, ['plugin:gone:x', FOOT_REPOS]).map((i) => i.id)[0], FOOT_REPOS);
});

test('上移至选项卡：条目从 sfoot 消失并落到选项卡条末尾', () => {
  const items = buildFootItems(plugins);
  const prefs = { footOrder: items.map((i) => i.id) };
  const patch = promoteToTab(prefs, FOOT_REPOS);
  const next = { ...prefs, ...patch };
  const { tabs, foot } = splitFoot(items, next.footTabs);
  assert.deepEqual(tabs.map((i) => i.id), [FOOT_REPOS]);
  assert.ok(!foot.some((i) => i.id === FOOT_REPOS), 'sfoot 里不再出现');
  // 重复上移不产生第二个选项卡
  const again = promoteToTab(next, FOOT_REPOS);
  assert.deepEqual(again.footTabs, [FOOT_REPOS]);
});

test('移回底部：选项卡消失，回到 footOrder 里原来的位置', () => {
  const items = buildFootItems(plugins);
  const ids = items.map((i) => i.id);
  const prefs = { footOrder: ids, footTabs: [footItemId('p2', 'board')] };
  const next = { ...prefs, ...demoteToFoot(prefs, footItemId('p2', 'board')) };
  const { tabs, foot } = splitFoot(items, next.footTabs);
  assert.equal(tabs.length, 0);
  assert.deepEqual(foot.map((i) => i.id), ids, '顺序仍是原位');
});

test('footTabs 里的失效 id 自动丢弃（插件被禁用后选项卡不空挂）', () => {
  const items = buildFootItems(plugins);
  const { tabs, foot } = splitFoot(items, ['plugin:gone:x', FOOT_REPOS]);
  assert.deepEqual(tabs.map((i) => i.id), [FOOT_REPOS]);
  assert.equal(foot.length, items.length - 1);
});

test('编辑态拖拽排序：前/后落点，其余相对序不变', () => {
  const ids = ['a', 'b', 'c', 'd'];
  assert.deepEqual(reorderIds(ids, 'd', 'b', 'before'), ['a', 'd', 'b', 'c']);
  assert.deepEqual(reorderIds(ids, 'a', 'c', 'after'), ['b', 'c', 'a', 'd']);
  assert.deepEqual(reorderIds(ids, 'a', 'a', 'after'), ids, '拖自己 = 不动');
  assert.deepEqual(reorderIds(ids, 'a', 'zz', 'after'), ids, '目标不在清单 = 不动');
});

test('选中判定：插件页按 pluginId+pageId，内置页按 view，开关项永不选中', () => {
  const items = buildFootItems(plugins);
  const [p1, , repos, customize] = items;
  assert.equal(isFootActive(p1, { pluginId: 'p1', pageId: 'home' }), true);
  assert.equal(isFootActive(p1, { pluginId: 'p1', pageId: 'board' }), false);
  assert.equal(isFootActive(repos, { view: 'repos' }), true);
  assert.equal(isFootActive(repos, { view: 'dir' }), false);
  assert.equal(isFootActive(customize, { view: 'repos' }), false);
});
