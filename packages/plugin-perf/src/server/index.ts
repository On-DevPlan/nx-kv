// CLI 性能插件：本机 CLI 启动基准的可视化（#341）。只注册 rpc + client 页面 + 侧栏条目，
// 不占 pretask / gettask 生命周期点。「只在开发期可见」由 client 自查实现：
// server 的 status rpc 报 available（serve 以仓库根为工作目录），不满足时 client 不注册任何 UI。
import { definePlugin, paramsOf } from '@nx-kv/plugin-sdk';
import { benchAvailable, lastReport, runBench } from './bench.js';

export default definePlugin({
  id: 'perf',
  version: '0.1.0',
  api: '^1',
  name: 'CLI 性能',
  description: '本机 CLI 启动基准：spawn 真实 CLI 计时，看 p50/p95 与启动税倍数；只在仓库根起的 serve（开发期）可见。',
  icon: 'clock',
  order: 90,
  defaultEnabled: true,
  rpc: {
    async status() {
      return { available: benchAvailable(), report: lastReport() };
    },
    async run(_ctx, raw) {
      const p = paramsOf(raw);
      const runs = Math.min(20, Math.max(3, Number(p.runs) || 6));
      const warmup = Math.min(5, Math.max(0, Number(p.warmup ?? 1) || 0));
      return runBench({ runs, warmup });
    },
  },
});
