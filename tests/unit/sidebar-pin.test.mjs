// #271：行菜单去掉「归入看板 / 移入分区」，置顶补丁在命名空间聚焦时写 ns.items、其余视图写 order。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pinPatch } from '../../src/web/frontend/components/sidebar/pin.js';
import { rowMenuItems } from '../../src/web/frontend/components/sidebar/row-menu.jsx';

const NS = [
  { id: 'ns_data', name: '数据', items: ['k/alpha', 'k/beta', 'board:b1'] },
  { id: 'ns_misc', name: '杂项', items: ['k/alpha', 'k/gamma'] },
];

test('#271 pinPatch：命名空间聚焦时把条目提到当前分区首位，其它分区不动', () => {
  const patch = pinPatch({ order: [], namespaces: NS, focusNs: 'ns_data' }, { type: 'repo', key: 'k/beta' });
  assert.equal(patch.order[0], 'k/beta');
  assert.deepEqual(patch.namespaces[0].items, ['k/beta', 'k/alpha', 'board:b1']);
  assert.deepEqual(patch.namespaces[1].items, ['k/alpha', 'k/gamma'], '多归属的另一个分区不跟着改');
});

test('#271 pinPatch：focusNs 缺省 = 默认聚焦第一个分区', () => {
  const patch = pinPatch({ order: [], namespaces: NS }, { type: 'repo', key: 'k/beta' });
  assert.deepEqual(patch.namespaces[0].items, ['k/beta', 'k/alpha', 'board:b1']);
});

test('#271 pinPatch：看板行用 board:<id> 键置顶', () => {
  const patch = pinPatch({ order: [], namespaces: NS, focusNs: 'ns_data' }, { type: 'board', id: 'b1' });
  assert.equal(patch.order[0], 'board:b1');
  assert.deepEqual(patch.namespaces[0].items, ['board:b1', 'k/alpha', 'k/beta']);
});

test('#271 pinPatch：运行中 / 全部 topic 视图只写 order，不改分区', () => {
  for (const focusNs of ['__ACTIVE__', '__ALL_TOPICS__']) {
    const patch = pinPatch({ order: ['k/other'], namespaces: NS, focusNs }, { type: 'repo', key: 'k/beta' });
    assert.deepEqual(patch.order, ['k/beta', 'k/other']);
    assert.equal(patch.namespaces, undefined, `${focusNs} 不应改分区`);
  }
});

test('#271 pinPatch：无分区平铺只写 order；已置顶去重', () => {
  const patch = pinPatch({ order: ['k/alpha', 'k/beta'] }, { type: 'repo', key: 'k/beta' });
  assert.deepEqual(patch.order, ['k/beta', 'k/alpha']);
  assert.equal(patch.namespaces, undefined);
});

test('#271 pinPatch：聚焦分区不含该条目时只写 order', () => {
  const patch = pinPatch({ order: [], namespaces: NS, focusNs: 'ns_misc' }, { type: 'repo', key: 'k/beta' });
  assert.deepEqual(patch.order, ['k/beta']);
  assert.equal(patch.namespaces, undefined);
});

test('#271 仓库行菜单只留「打开详情 / 置顶」，不再有归入与移入分区', () => {
  const noop = () => {};
  const items = rowMenuItems({
    row: { type: 'repo', key: 'k/alpha', name: 'alpha', pending: 0, claimed: 0, waiting: false },
    toast: noop,
    dialog: async () => null,
  });
  const labels = items.filter((x) => typeof x === 'object').map((x) => x.label);
  assert.deepEqual(labels, ['打开详情', '置顶']);
  assert.ok(!labels.some((l) => l.includes('归入') || l.includes('移入') || l.includes('移出')));
});

test('#271 看板行菜单不再有移入/移出分区', () => {
  const items = rowMenuItems({
    row: { type: 'board', id: 'b1', key: 'b1', name: '组一', count: 0, pending: 0, claimed: 0, waiting: false },
    toast: () => {},
    dialog: async () => null,
  });
  const labels = items.filter((x) => typeof x === 'object').map((x) => x.label);
  assert.ok(labels.some((l) => l.includes('打开该看板')));
  assert.ok(labels.some((l) => l.includes('删除看板')));
  assert.ok(!labels.some((l) => l.includes('归入') || l.includes('移入') || l.includes('移出')));
});
