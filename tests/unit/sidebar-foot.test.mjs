// #314 sfoot 条目模型的纯函数验证（上移至选项卡 / 移回底部 / 排序 / 默认序）。
// #328 追加「更多」桶：移入更多 / 移回 / 三份拆分互斥 / 失效 id 自愈。
// #351 「自定义侧边栏」开关下线：默认序不再有开关项，存量脏 id 走自愈。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FOOT_REPOS, buildFootItems, demoteToFoot, footItemId, hideToMore,
  isFootActive, moveToMore, orderFoot, promoteToTab, reorderIds, restoreFromMore, splitFoot, togglePinned,
} from '../../src/web/frontend/components/sidebar/foot-model.js';

const plugins = [
  { pluginId: 'p1', entry: { id: 'e1', page: 'home', label: '插件首页' }, title: '插件首页', icon: 'list' },
  { pluginId: 'p2', entry: { id: 'e2', page: 'board', label: '看板' }, title: '看板', icon: '' },
];

test('默认序：插件条目 → 仓库管理（#351 起无开关项）', () => {
  const items = buildFootItems(plugins);
  assert.deepEqual(items.map((i) => i.id), [footItemId('p1', 'home'), footItemId('p2', 'board'), FOOT_REPOS]);
  assert.equal(items[0].hash, '#/plugin/p1/home');
  assert.equal(items[2].hash, '#/repos');
  assert.equal(items[1].icon, 'list', '插件没给 icon 时回退 list');
});

test('footOrder 决定显示序；未登记的新条目按默认序追加', () => {
  const items = buildFootItems(plugins);
  const ordered = orderFoot(items, [FOOT_REPOS]);
  assert.deepEqual(ordered.map((i) => i.id)[0], FOOT_REPOS);
  assert.deepEqual(ordered.map((i) => i.id).slice(1), [footItemId('p1', 'home'), footItemId('p2', 'board')]);
  // 脏 id（插件被禁用）直接丢弃，不会卡位
  assert.deepEqual(orderFoot(items, ['plugin:gone:x', FOOT_REPOS]).map((i) => i.id)[0], FOOT_REPOS);
  // #351 存量自愈：升级前存盘的 'customize' 开关项不再出现
  assert.ok(!orderFoot(items, ['customize', FOOT_REPOS]).some((i) => i.id === 'customize'));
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

test('拖拽排序：前/后落点，其余相对序不变', () => {
  const ids = ['a', 'b', 'c', 'd'];
  assert.deepEqual(reorderIds(ids, 'd', 'b', 'before'), ['a', 'd', 'b', 'c']);
  assert.deepEqual(reorderIds(ids, 'a', 'c', 'after'), ['b', 'c', 'a', 'd']);
  assert.deepEqual(reorderIds(ids, 'a', 'a', 'after'), ids, '拖自己 = 不动');
  assert.deepEqual(reorderIds(ids, 'a', 'zz', 'after'), ids, '目标不在清单 = 不动');
});

// ---- #328 「更多」桶 ----

test('移入更多：条目从 sfoot 消失，重复移入不产生第二份', () => {
  const items = buildFootItems(plugins);
  const prefs = { footOrder: items.map((i) => i.id) };
  const patch = moveToMore(prefs, FOOT_REPOS);
  const next = { ...prefs, ...patch };
  const { foot, more } = splitFoot(items, next.footTabs, next.footMore);
  assert.deepEqual(more.map((i) => i.id), [FOOT_REPOS]);
  assert.ok(!foot.some((i) => i.id === FOOT_REPOS), 'sfoot 里不再出现');
  const again = { ...next, ...moveToMore(next, FOOT_REPOS) };
  assert.deepEqual(again.footMore, [FOOT_REPOS], '重复移入 = 幂等');
});

test('移入更多：footOrder 不动，移回后回到原位', () => {
  const items = buildFootItems(plugins);
  const ids = items.map((i) => i.id);
  const prefs = { footOrder: ids };
  const next = { ...prefs, ...moveToMore(prefs, footItemId('p1', 'home')) };
  const restored = { ...next, ...restoreFromMore(next, footItemId('p1', 'home')) };
  const { foot, more } = splitFoot(items, restored.footTabs, restored.footMore);
  assert.deepEqual(foot.map((i) => i.id), ids, '移回后顺序仍是原位');
  assert.deepEqual(more, [], '「更多」清空后 sfoot 不显示「…」');
  assert.deepEqual(restoreFromMore(next, 'not-in-more').footMore, next.footMore, '移回不存在的 id = 无副作用');
});

test('splitFoot 三份互斥：选项卡与「更多」同 id 冲突时选项卡优先', () => {
  const items = buildFootItems(plugins);
  const repos = footItemId('p1', 'home');
  const { tabs, foot, more } = splitFoot(items, [repos], [repos, FOOT_REPOS]);
  assert.deepEqual(tabs.map((i) => i.id), [repos]);
  assert.deepEqual(more.map((i) => i.id), [FOOT_REPOS], '同 id 已在选项卡 = 不再进「更多」');
  assert.ok(!foot.some((i) => i.id === repos || i.id === FOOT_REPOS));
});

test('footMore 里的失效 id 自动丢弃（插件被禁用后「…」不空挂）', () => {
  const items = buildFootItems(plugins);
  const { more } = splitFoot(items, [], ['plugin:gone:x', FOOT_REPOS]);
  assert.deepEqual(more.map((i) => i.id), [FOOT_REPOS]);
});

// ---- #251 「更多」面板的单枚 PIN 开关 ----

test('hideToMore：选项卡里的条目也能收起（同时摘出 footTabs）', () => {
  const items = buildFootItems(plugins);
  const prefs = { footOrder: items.map((i) => i.id), footTabs: [FOOT_REPOS] };
  const next = { ...prefs, ...hideToMore(prefs, FOOT_REPOS) };
  const { tabs, foot, more } = splitFoot(items, next.footTabs, next.footMore);
  assert.deepEqual(tabs, [], '不得留在选项卡');
  assert.deepEqual(more.map((i) => i.id), [FOOT_REPOS]);
  assert.ok(!foot.some((i) => i.id === FOOT_REPOS));
});

test('togglePinned：收起 ⇄ 置顶，置顶回底部而不是回选项卡', () => {
  const items = buildFootItems(plugins);
  const prefs = { footOrder: items.map((i) => i.id), footTabs: [FOOT_REPOS] };
  const hidden = { ...prefs, ...togglePinned(prefs, FOOT_REPOS) };
  assert.deepEqual(hidden.footMore, [FOOT_REPOS]);
  assert.deepEqual(hidden.footTabs, []);
  const shown = { ...hidden, ...togglePinned(hidden, FOOT_REPOS) };
  const { tabs, foot, more } = splitFoot(items, shown.footTabs, shown.footMore);
  assert.deepEqual(more, []);
  assert.deepEqual(tabs, [], '不恢复成选项卡');
  assert.deepEqual(foot.map((i) => i.id), items.map((i) => i.id));
});

test('选中判定：插件页按 pluginId+pageId，内置页按 view', () => {
  const items = buildFootItems(plugins);
  const [p1, , repos] = items;
  assert.equal(isFootActive(p1, { pluginId: 'p1', pageId: 'home' }), true);
  assert.equal(isFootActive(p1, { pluginId: 'p1', pageId: 'board' }), false);
  assert.equal(isFootActive(repos, { view: 'repos' }), true);
  assert.equal(isFootActive(repos, { view: 'dir' }), false);
});
