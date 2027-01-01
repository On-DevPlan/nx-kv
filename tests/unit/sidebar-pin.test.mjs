// #271：行菜单去掉「归入看板 / 移入分区」，置顶补丁在命名空间聚焦时写 ns.items、其余视图写 order。
// #272：置顶可取消（还原原位），仓库行可直接在文件资源管理器中打开。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPinned, pinPatch, unpinPatch } from '../../src/web/frontend/components/sidebar/pin.js';
import { rowMenuItems } from '../../src/web/frontend/components/sidebar/row-menu.jsx';

const NS = [
  { id: 'ns_data', name: '数据', items: ['k/alpha', 'k/beta', 'board:b1'] },
  { id: 'ns_misc', name: '杂项', items: ['k/alpha', 'k/gamma'] },
];

const repoRow = (key) => ({ type: 'repo', key, name: key, pending: 0, claimed: 0, waiting: false });

/** 应用一层 Partial<Prefs> 补丁（与 updatePrefs 的浅合并同口径） */
function apply(prefs, patch) {
  return { ...prefs, ...patch };
}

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

test('#272 分区视图：置顶后菜单变「取消置顶」，取消后回到原位', () => {
  const row = repoRow('k/beta');
  const base = { order: ['k/gamma', 'k/beta'], namespaces: NS, focusNs: 'ns_data' };
  assert.equal(isPinned(base, row), false);

  const pinned = apply(base, pinPatch(base, row));
  assert.equal(isPinned(pinned, row), true);
  assert.deepEqual(pinned.namespaces[0].items, ['k/beta', 'k/alpha', 'board:b1']);
  assert.deepEqual(pinned.order, ['k/beta', 'k/gamma']);

  const unpinned = apply(pinned, unpinPatch(pinned, row));
  assert.equal(isPinned(unpinned, row), false);
  assert.deepEqual(unpinned.namespaces[0].items, ['k/alpha', 'k/beta', 'board:b1'], '分区内还原到原下标');
  assert.deepEqual(unpinned.order, ['k/gamma', 'k/beta'], 'order 还原到原下标');
  assert.equal(unpinned.pinPrev && unpinned.pinPrev['k/beta'], undefined, '记档清掉');
});

test('#272 平铺 / 运行中视图：置顶后取消，order 还原', () => {
  const row = repoRow('k/delta');
  const base = { order: ['k/alpha', 'k/gamma'] };
  const pinned = apply(base, pinPatch(base, row));
  assert.equal(isPinned(pinned, row), true, 'order 首位 = 已置顶');
  assert.deepEqual(pinned.order, ['k/delta', 'k/alpha', 'k/gamma']);
  const unpinned = apply(pinned, unpinPatch(pinned, row));
  assert.equal(isPinned(unpinned, row), false);
  assert.deepEqual(unpinned.order, ['k/alpha', 'k/gamma']);
});

test('#272 旧存盘没有 pinPrev：取消置顶也能把条目从首位挪走', () => {
  const row = repoRow('k/beta');
  const legacy = { order: ['k/beta', 'k/alpha'], namespaces: [{ id: 'ns_data', name: '数据', items: ['k/beta', 'k/alpha'] }], focusNs: 'ns_data' };
  assert.equal(isPinned(legacy, row), true);
  const unpinned = apply(legacy, unpinPatch(legacy, row));
  assert.equal(isPinned(unpinned, row), false);
  assert.deepEqual(unpinned.namespaces[0].items, ['k/alpha', 'k/beta']);
});

test('#272 仓库行菜单：查看属性 / 工作台 topic / 文件资源管理器 / 快速成组 / 快速加入某个组 / 置顶（或取消置顶）', () => {
  const noop = () => {};
  const plain = rowMenuItems({ row: repoRow('k/alpha'), prefs: { order: [] }, toast: noop, dialog: async () => null });
  const labels = plain.filter((x) => typeof x === 'object').map((x) => x.label);
  assert.deepEqual(labels, ['查看仓库属性', '打开工作台（topic）', '在文件资源管理器中打开', '快速成组（拉入其他仓库）…', '快速加入某个组…', '置顶']);
  assert.ok(!labels.some((l) => l.includes('归入') || l.includes('移入') || l.includes('移出')));

  const pinned = rowMenuItems({ row: repoRow('k/alpha'), prefs: { order: ['k/alpha'] }, toast: noop, dialog: async () => null });
  const pinnedLabels = pinned.filter((x) => typeof x === 'object').map((x) => x.label);
  assert.ok(pinnedLabels.includes('取消置顶'), JSON.stringify(pinnedLabels));
  assert.ok(!pinnedLabels.includes('置顶'), JSON.stringify(pinnedLabels));
});

test('#292 快速成组：仓库行点菜单回调拿得到本行；参考仓库不出这一项', () => {
  const hit = [];
  const items = rowMenuItems({
    row: { ...repoRow('k/alpha'), name: 'alpha 项目' },
    prefs: {},
    toast: () => {},
    dialog: async () => null,
    onQuickGroup: (row) => hit.push(row),
  });
  const item = items.find((x) => typeof x === 'object' && x.label === '快速成组（拉入其他仓库）…');
  assert.ok(item, '开发仓库有「快速成组」');
  item.onClick();
  assert.equal(hit.length, 1);
  assert.equal(hit[0].key, 'k/alpha');

  const refItems = rowMenuItems({
    row: { ...repoRow('k/ref'), repoType: 'ref' },
    prefs: {},
    toast: () => {},
    dialog: async () => null,
    onQuickGroup: () => {},
  });
  assert.ok(!refItems.some((x) => typeof x === 'object' && x.label.includes('快速成组')), '参考仓库不进组');
});

test('#305 快速加入某个组：仓库行点菜单回调拿得到本行；参考仓库不出这一项', () => {
  const hit = [];
  const items = rowMenuItems({
    row: { ...repoRow('k/alpha'), name: 'alpha 项目' },
    prefs: {},
    toast: () => {},
    dialog: async () => null,
    onQuickJoin: (row) => hit.push(row),
  });
  const item = items.find((x) => typeof x === 'object' && x.label === '快速加入某个组…');
  assert.ok(item, '开发仓库有「快速加入某个组」');
  item.onClick();
  assert.equal(hit.length, 1);
  assert.equal(hit[0].key, 'k/alpha');

  const refItems = rowMenuItems({
    row: { ...repoRow('k/ref'), repoType: 'ref' },
    prefs: {},
    toast: () => {},
    dialog: async () => null,
    onQuickJoin: () => {},
  });
  assert.ok(!refItems.some((x) => typeof x === 'object' && x.label.includes('快速加入')), '参考仓库不进组');
});

test('#292 添加成员：看板行菜单新增入口并把整行交给父级', () => {
  const hit = [];
  const items = rowMenuItems({
    row: { type: 'board', id: 'b1', key: 'b1', name: '组一', count: 2, pending: 0, claimed: 0, waiting: false },
    toast: () => {},
    dialog: async () => null,
    onAddMembers: (row) => hit.push(row),
  });
  const item = items.find((x) => typeof x === 'object' && x.label === '添加成员…');
  assert.ok(item, '看板行有「添加成员」');
  item.onClick();
  assert.equal(hit.length, 1);
  assert.equal(hit[0].id, 'b1');
});

test('#272 文件资源管理器项：按 repoId 调 repo.open；失败走 toast', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (path, init) => {
    calls.push({ path, init });
    return { json: async () => ({ ok: true, data: { opened: 'D:/x' } }) };
  };
  try {
    const items = rowMenuItems({
      row: { ...repoRow('k/alpha'), repoId: 'repo_1' },
      prefs: {},
      toast: () => {},
      dialog: async () => null,
    });
    const item = items.find((x) => typeof x === 'object' && x.label === '在文件资源管理器中打开');
    assert.ok(item, '菜单项存在');
    await item.onClick();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, '/api/repos/open');
    assert.equal(calls[0].init.method, 'POST');
    assert.deepEqual(JSON.parse(calls[0].init.body), { id: 'repo_1' });
  } finally {
    globalThis.fetch = original;
  }

  const toasts = [];
  globalThis.fetch = async () => ({ json: async () => ({ ok: false, error: 'repo 不存在' }) });
  try {
    const items = rowMenuItems({ row: { ...repoRow('k/alpha'), repoId: 'bad' }, prefs: {}, toast: (m) => toasts.push(m), dialog: async () => null });
    await items.find((x) => typeof x === 'object' && x.label === '在文件资源管理器中打开').onClick();
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(toasts[0] && toasts[0].includes('打开目录失败'), JSON.stringify(toasts));
  } finally {
    globalThis.fetch = original;
  }
});

test('#313 右键菜单快速跳转：仓库行跳属性页与分组 topic；看板行跳组 topic 与成员仓库属性', () => {
  const nav = [];
  const onNavigate = (h) => nav.push(h);
  const repoItems = rowMenuItems({
    row: { ...repoRow('github.com/me/x'), name: 'x', boards: [{ id: 'b1', key: 'bx', name: '组一' }] },
    prefs: {},
    toast: () => {},
    dialog: async () => null,
    onNavigate,
  });
  const labels = repoItems.filter((x) => typeof x === 'object' && x.kind === undefined).map((x) => x.label);
  assert.ok(labels.includes('查看仓库属性'));
  assert.ok(labels.includes('分组 topic · 组一'));
  repoItems.find((x) => typeof x === 'object' && x.label === '查看仓库属性').onClick();
  repoItems.find((x) => typeof x === 'object' && x.label === '分组 topic · 组一').onClick();
  assert.deepEqual(nav, ['#/repo/github.com%2Fme%2Fx', '#/group/b1']);

  const boardItems = rowMenuItems({
    row: { type: 'board', id: 'b1', key: 'bx', name: '组一', count: 1, members: ['k/alpha'], pending: 0, claimed: 0, waiting: false },
    prefs: {},
    repos: [{ key: 'k/alpha', name: 'alpha 项目' }],
    toast: () => {},
    dialog: async () => null,
    onNavigate,
  });
  const boardLabels = boardItems.filter((x) => typeof x === 'object' && x.kind === undefined).map((x) => x.label);
  assert.ok(boardLabels.includes('打开该组 topic'));
  assert.ok(boardLabels.includes('仓库属性 · alpha 项目'));
  boardItems.find((x) => typeof x === 'object' && x.label === '打开该组 topic').onClick();
  boardItems.find((x) => typeof x === 'object' && x.label === '仓库属性 · alpha 项目').onClick();
  assert.deepEqual(nav.slice(2), ['#/group/b1', '#/repo/k%2Falpha']);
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
