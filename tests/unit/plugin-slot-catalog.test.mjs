// 槽位契约层：
//   ① definePlugin 必填跟占用走——纯 gettask 插件不需要 entries/buildDraft；
//   ② 宿主 server 加载同口径放宽，纯 gettask 外部插件包可加载、listEntries 不崩；
//   ③ nxkv 清单身份名片——产物加载失败时 listPlugins 仍显示 name/desc/icon/order；
//   ④ client UI 注册表载入期闭合校验——坏 pages/sidebar 条目剥离 + console.error 明细；
//   ⑤ 右栏页签并存（槽位 rail.panel）——插件页与进程面板共存，单例不清场。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';

// ── ① SDK：definePlugin 必填跟占用走 ─────────────────────────────
test('definePlugin：纯 gettask 插件（无 entries/buildDraft）通过校验', async () => {
  const sdk = await import('../../packages/plugin-sdk/src/index.ts');
  const plugin = sdk.definePlugin({
    id: 'pure-gettask', version: '0.1.0', api: '^1', name: '纯取数',
    gettask() { return []; },
    candidates() { return []; },
  });
  assert.equal(plugin.id, 'pure-gettask');
});

test('definePlugin：占 pretask 但残缺（只有 buildDraft 没有 entries）被拒', async () => {
  const sdk = await import('../../packages/plugin-sdk/src/index.ts');
  assert.throws(
    () => sdk.definePlugin({
      id: 'half-pretask', version: '0.1.0', api: '^1', name: '残缺',
      buildDraft() { return { body: 'x' }; },
    }),
    /entries/,
  );
});

test('definePlugin：占 pretask 齐全照常通过；api/id 校验不松动', async () => {
  const sdk = await import('../../packages/plugin-sdk/src/index.ts');
  assert.throws(() => sdk.definePlugin({ id: 'x:y', version: '0.1.0', api: '^1', name: 'n', entries() { return []; }, buildDraft() { return { body: '' }; } }), /非法插件 id/);
  assert.throws(() => sdk.definePlugin({ id: 'ok', version: '0.1.0', api: '^2', name: 'n', entries() { return []; }, buildDraft() { return { body: '' }; } }), /api/);
});

// ── ②/③ 宿主 server 加载：纯 gettask 包 + 清单名片 ──────────────
function writePlugin(root, id, { pure = false, missingServer = false, identity = {} } = {}) {
  const dir = join(root, `plugin-${id}`);
  mkdirSync(join(dir, 'dist', 'server'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      {
        name: `nx-kv-${id}`, version: '0.0.1', type: 'module',
        nxkv: { api: '^1', server: 'dist/server/index.js', ...identity },
      },
      null, 2,
    ),
    'utf8',
  );
  if (!missingServer) {
    const pretask = pure
      ? ''
      : `entries() { return []; }, buildDraft() { throw new Error('no'); },`;
    writeFileSync(
      join(dir, 'dist', 'server', 'index.js'),
      `export default { id: ${JSON.stringify(id)}, version: '0.0.1', api: '^1', name: '示例', order: 50, ` +
        `${pretask} gettask() { return []; } };\n`,
      'utf8',
    );
  }
  return dir;
}

test('宿主加载：纯 gettask 外部插件包通过（无 entries/buildDraft）', async () => {
  await createTestStore();
  const root = mkdtempSync(join(tmpdir(), 'nxkv-slot-'));
  try {
    writePlugin(root, 'pure-gt', { pure: true });
    const oldDirs = process.env.NX_KV_PLUGIN_DIRS;
    process.env.NX_KV_PLUGIN_DIRS = root;
    const registry = await import('../../src/modules/plugin/registry.ts');
    const host = await import('../../src/modules/plugin/host.ts');
    try {
      registry.resetPluginCache();
      const loaded = await registry.loadPlugins();
      const hit = loaded.find((l) => l.plugin?.id === 'pure-gt');
      assert.ok(hit, '纯 gettask 插件被加载');
      assert.equal(hit.error, '');
      assert.deepEqual(hit.plugin.gettask(), [], 'gettask 可调');

      host.resetActivation();
      const entries = await host.listEntries({});
      assert.equal(entries.warnings.some((w) => w.includes('pure-gt')), false, 'listEntries 对纯 gettask 插件零告警');
    } finally {
      if (oldDirs === undefined) delete process.env.NX_KV_PLUGIN_DIRS;
      else process.env.NX_KV_PLUGIN_DIRS = oldDirs;
      registry.resetPluginCache();
      host.resetActivation();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('清单名片：server 产物缺失时 listPlugins 显示 nxkv 身份 + 错误', async () => {
  await createTestStore();
  const root = mkdtempSync(join(tmpdir(), 'nxkv-slot-'));
  try {
    writePlugin(root, 'bad-gt', {
      missingServer: true,
      identity: { name: '坏产物名片', description: '清单兜底的身份描述', icon: 'assets/icon.svg', order: 77 },
    });
    const oldDirs = process.env.NX_KV_PLUGIN_DIRS;
    process.env.NX_KV_PLUGIN_DIRS = root;
    const registry = await import('../../src/modules/plugin/registry.ts');
    const host = await import('../../src/modules/plugin/host.ts');
    try {
      registry.resetPluginCache();
      host.resetActivation();
      const list = await host.listPlugins();
      const hit = list.find((p) => p.name === '坏产物名片');
      assert.ok(hit, '设置页按清单名片显示插件名');
      assert.equal(hit.description, '清单兜底的身份描述');
      assert.equal(hit.icon, '', '加载失败插件没有 plugin.id，静态路由解析不到——不给图标死链');
      assert.equal(hit.order, 77);
      assert.notEqual(hit.error, '', '加载错误仍然可见');
    } finally {
      if (oldDirs === undefined) delete process.env.NX_KV_PLUGIN_DIRS;
      else process.env.NX_KV_PLUGIN_DIRS = oldDirs;
      registry.resetPluginCache();
      host.resetActivation();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ── ④ client UI 注册表：载入期闭合校验 ──────────────────────────
test('client registerPluginUi：坏 pages/sidebar 条目剥离，合法条目照常注册', async () => {
  const reg = await import('../../src/web/frontend/plugin-host/registry.ts');
  const errors = [];
  const origError = console.error;
  console.error = (...args) => { errors.push(args.join(' ')); };
  try {
    reg.registerPluginUi('ui-bad', {
      api: '^1',
      components: { good: () => null, tilted: () => null },
      pages: {
        good: { title: '正常页' },
        ghost: { title: '没有组件的页' },            // components 里没有 → 剥离
        tilted: { title: '区域写错', area: 'left' }, // area 不在目录 → 降级 main
      },
      sidebar: [
        { id: 'ok', label: '正常条目', page: 'good' },
        { id: 'gone', label: '悬空条目', page: 'nope' }, // 指向不存在的页 → 剥离
      ],
    });
  } finally {
    console.error = origError;
  }
  const def = reg.pluginUiOf('ui-bad');
  assert.ok(def, '合法部分照常注册');
  assert.deepEqual(Object.keys(def.pages).sort(), ['good', 'tilted'], '悬空页被剥离');
  assert.equal(def.pages.tilted.area, undefined, '非法 area 降级（落主区）');
  assert.deepEqual(def.sidebar.map((e) => e.id), ['ok'], '悬空侧栏条目被剥离');
  const joined = errors.join('\n');
  assert.match(joined, /ghost/, '明细列出被剥离的页');
  assert.match(joined, /gone/, '明细列出被剥离的侧栏条目');
  assert.match(joined, /area='left'/, '明细列出非法 area');
});

// ── ⑤ 右栏页签并存（槽位 rail.panel）──────────────────────────
test('workspace：插件页 area:right 与进程面板页签并存，互不清场', async () => {
  const ws = await import('../../src/web/frontend/workspace.js');
  const { Model } = await import('flexlayout-react');
  const model = Model.fromJson(ws.initialLayoutJson());

  // 插件页 1 + 2（右栏）+ 进程面板：三页签共存
  for (const pageId of ['picker', 'annotate']) {
    ws.openPanel(model, {
      component: 'plugin-page', name: '插件页面',
      config: { pluginId: 'p1', pageId }, area: 'rightSidebar',
    });
  }
  ws.openPanel(model, { component: 'progress', name: '进程', config: { dirKey: 'k1' } });

  const tsId = ws.rightTabsetId(model);
  const ts = model.getNodeById(tsId);
  assert.equal(ts.getAttr('enableTabStrip'), true, '右栏有页签条');
  const comps = ts.getTabNodes().map((t) => t.getComponent());
  assert.deepEqual(comps, ['plugin-page', 'plugin-page', 'progress'], '三个右栏面板共存');

  // 单例进程换目录（config 变）：复用同一块且**不清**插件页签
  ws.openPanel(model, { component: 'progress', name: '进程', config: { dirKey: 'k2' } });
  const after = model.getNodeById(ws.rightTabsetId(model)).getTabNodes().map((t) => t.getComponent());
  assert.deepEqual(after, ['plugin-page', 'plugin-page', 'progress'], '换目录复用进程，插件页签保留');
  const progressTab = model.getNodeById(tsId).getTabNodes().find((t) => t.getComponent() === 'progress');
  assert.equal(progressTab.getConfig().dirKey, 'k2', '进程 config 已跟新');
});

// ── ⑥ 入口页只有一处槽位：pretask.form 已并入 pretask.panel ──────
test('槽位目录：pretask 家族只有 row + panel（form 与 panel 是同一个挂载点，不再拆两个 key）', async () => {
  const { SLOT_CATALOG } = await import('../../src/web/frontend/plugin-host/slots.ts');
  const keys = SLOT_CATALOG.map((s) => s.key);
  assert.deepEqual(
    keys.filter((k) => k.startsWith('pretask.')),
    ['pretask.row', 'pretask.panel'],
    '下拉行（list）+ 入口页（single）两处；曾经的 pretask.form 只是入口页的别名',
  );
});

test('槽位目录：七个 key 与声明字段一一对应（称呼以 key 为准，两个 ui.panel 是两个槽位）', async () => {
  const { SLOT_CATALOG, PAGE_AREAS } = await import('../../src/web/frontend/plugin-host/slots.ts');
  assert.deepEqual(
    SLOT_CATALOG.map((s) => `${s.key} ← ${s.decl}`),
    [
      'pretask.row ← entries()[].ui.row',
      'pretask.panel ← entries()[].ui.panel',
      'task.dock ← gettask()[].ui.panel',
      'sidebar.foot ← registerPlugin().sidebar[]',
      'plugin.page ← registerPlugin().pages[]（area 缺省）',
      'rail.panel ← registerPlugin().pages[].area = "right"',
      'toolbar.action ← toolbar()[].scopes（topic / task）',
    ],
    '改槽位 key / 声明字段必须同步改这张表与 B09 的槽位目录',
  );
  assert.deepEqual(PAGE_AREAS, ['main', 'right'], 'pages[].area 取值封闭');
});

test('task-template：需要填槽的入口用 ui.panel 指向入口页，不再声明 ui.form', async () => {
  await createTestStore();
  const host = await import('../../src/modules/plugin/host.ts');
  try {
    // 内置 ref 正文没有 {{槽位}}：不声明入口页（宿主直接生成草稿）
    const builtin = (await host.listEntries({})).entries.find((e) => e.id === 'task-template:ref');
    assert.ok(builtin, '内置入口在列');
    assert.equal(builtin.ui?.panel, undefined, '无槽位 = 不需要入口页');

    // 带槽位的模板：入口页走同一个 ui.panel 字段
    await host.callRpc('task-template', 'addTemplate', {
      name: '带槽模板', body: '# 标题\n\n问题：{{问题}}',
    });
    const entries = (await host.listEntries({})).entries;
    const slotEntry = entries.find((e) => e.id !== 'task-template:ref');
    assert.ok(slotEntry, '模板入口在列');
    assert.equal(slotEntry.ui?.panel, 'entry-form', '填槽页 = 入口页（pretask.panel）');
    assert.equal('form' in (slotEntry.ui || {}), false, 'ui.form 已删除，不允许残留第二写法');
  } finally {
    host.resetActivation();
  }
});
