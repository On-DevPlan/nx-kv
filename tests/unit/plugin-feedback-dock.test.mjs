// feedback 插件：纯面板条目（只占 task.dock，不产出交付提示词）。
//
// 这条测试锁的是「ack 与 feedback 解耦」的机制面：
//   · feedback 是一个**插件包**（默认启用、可在设置里关）；
//   · 它只声明 ui.panel，没有模板 → 不进提示词段注册表、不进领取交付；
//   · 关掉插件后 dock tab 消失，而 ack 段（promptplug 的 get 链）完全不受影响。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

test('feedback 插件：默认启用、只占 dock、不进交付提示词；ack 段独立', async () => {
  const s = await createTestStore();
  try {
    const { listGetTaskEntries, collectGetTaskBlocks } = await import('../../src/modules/plugin/gettask.ts');
    const host = await import('../../src/modules/plugin/host.ts');
    const { externalSegments } = await import('../../src/modules/promptplug/external.ts');
    const { groupPluginIds } = await import('../../src/modules/promptplug/registry.ts');
    const { assembleDelivery } = await import('../../src/modules/claim/assemble.ts');

    // ① 声明面：一个条目，有 ui.panel、没有模板。
    const decl = await listGetTaskEntries({});
    const hit = decl.entries.find((e) => e.segment === 'plugin:feedback:feedback');
    assert.ok(hit, 'feedback 声明了 dock 条目');
    assert.equal(hit.pluginId, 'feedback');
    assert.equal(hit.ui.panel, 'feedback', '条目指向 client 注册的面板组件');
    assert.equal(hit.label, '反馈');
    assert.equal(String(hit.template || ''), '', '纯面板条目没有模板');

    // ② 默认启用（设置页开关是「可关」而不是「默认关」）。
    const list = await host.listPlugins();
    const summary = list.find((p) => p.id === 'feedback');
    assert.ok(summary, '插件清单里能看到 feedback');
    assert.equal(summary.enabled, true, 'defaultEnabled = true');

    // ③ 不进提示词段注册表（所以设置→提示词模板里不会多出一段）。
    const segs = await externalSegments();
    assert.equal(
      segs.some((x) => x.id === 'plugin:feedback:feedback'),
      false,
      '纯面板条目不是提示词段',
    );

    // ④ 不进交付区块（data() 都没有，宿主也不该调）。
    const blocks = await collectGetTaskBlocks({ id: 12, text: '登录页', status: 'done' }, {});
    assert.equal(
      blocks.blocks.some((b) => b.pluginId === 'feedback'),
      false,
      '纯面板条目不出交付区块',
    );

    // ⑤ ack 段与 feedback 无关：它在 promptplug 的 get 链里，仍按 order 70 存在。
    const getChain = groupPluginIds('get');
    assert.ok(getChain.includes('ack'), 'ack 仍是内置提示词段');
    const ackIdx = getChain.indexOf('ack');
    assert.ok(ackIdx > 0, 'ack 在 get 链中');
    const out = await assembleDelivery({
      task: { id: 12, text: '# 登录页\n\n做一个登录页。' },
      attachCtx: null,
      goalCtx: null,
      groupCtx: null,
      queueInfo: null,
      gettaskBlocks: [],
    });
    assert.match(out.instruction, /nx-kv\.ack|<nx-kv\.ack>/, 'ack 段照旧进交付');
    assert.doesNotMatch(out.instruction, /nxkv\.plugin\.feedback\.dock/, 'feedback 不出区块');

    // ⑥ 关掉插件：dock 条目消失，ack 段不变。
    await host.setPluginEnabled('feedback', false);
    const afterOff = await listGetTaskEntries({});
    assert.equal(
      afterOff.entries.some((e) => e.segment === 'plugin:feedback:feedback'),
      false,
      '禁用后 dock tab 不再出现',
    );
    assert.deepEqual(groupPluginIds('get'), getChain, '禁用插件不影响提示词链');

    // 复原：同一测试进程里后续用例不该看到被改过的开关。
    await host.setPluginEnabled('feedback', true);
  } finally {
    s.reset();
  }
});
