// CLI 性能插件：宿主加载 + rpc 契约。status 验证可用性口径；run 跑最小轮次（真实 spawn）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

test('插件宿主加载 perf：默认启用、不占入口、status 报开发期可用', async () => {
  const s = await createTestStore();
  try {
    const host = await import('../../src/modules/plugin/host.ts');
    const plugins = await host.listPlugins();
    const perf = plugins.find((p) => p.id === 'perf');
    assert.ok(perf, 'perf 插件已加载（plugins.generated 清单）');
    assert.equal(perf.error, '');
    assert.equal(perf.enabled, true, '默认启用');
    assert.equal(perf.entryCount, 0, '不占 pretask 入口（纯 rpc + 页面插件）');
    const st = await host.callRpc('perf', 'status');
    assert.equal(st.available, true, '测试进程 cwd = 仓库根，开发期可用');
    assert.equal(st.report, null, '新进程没有历史结果');
    await assert.rejects(() => host.callRpc('perf', 'nope'), /没有 RPC 方法/);
  } finally {
    s.reset();
  }
});

test('perf run：最小轮次产出报告并留进程内存', async () => {
  const s = await createTestStore();
  try {
    const host = await import('../../src/modules/plugin/host.ts');
    const report = await host.callRpc('perf', 'run', { runs: 3, warmup: 0 });
    assert.equal(report.targets.length, 2, 'CLI + node 空载两档');
    assert.ok(report.taxRatio > 0, '启动税倍数已算');
    assert.equal(report.targets[0].stat.runs, 3);
    assert.ok(report.baseline.topFixes.length > 0, '#337 存档随报告带回');
    const st = await host.callRpc('perf', 'status');
    assert.ok(st.report, '跑完留存在进程内存');
    assert.equal(st.report.taxRatio, report.taxRatio);
  } finally {
    s.reset();
  }
});
