// perf 页的 API 收口：页面组件只消费这里的函数，不直接调 api()（模板约定）。
import { api } from '../../api/client.js';

/** 一档基准（CLI / node 空载）的统计块。 */
export interface PerfStat {
  warmup: number;
  runs: number;
  min: number;
  p50: number;
  p95: number;
  max: number;
  mean: number;
  samples: number[];
}

export interface PerfTarget {
  label: string;
  command: string;
  stat: PerfStat;
}

/** perf.run / perf.show 的出站形状（后端 src/modules/perf/service.ts 是唯一真相）。 */
export interface PerfReport {
  measuredAt: string;
  targets: PerfTarget[];
  taxRatio: number;
  baseline: {
    date: string;
    startupTax: string;
    nodeIdleMs: number;
    modules: string;
    resolveCalls: number;
    loadMs: number;
    bottleneck: string;
    topFixes: string[];
  };
}

/** 跑一轮基准（POST /api/perf/run；耗时约 runs×3s，前端要在途守卫防连点）。
 * 超时必须显式放大：api 客户端默认 30s，而默认口径（7 次 CLI ≈ 29s + 空载）正好压线，
 * 机器一忙必被 abort 成「基准失败」（探针实测踩中）。3min 覆盖 runs=20 的最坏档。 */
export function runBench(runs: number): Promise<PerfReport> {
  return api('/api/perf/run', { method: 'POST', body: { runs, warmup: 1 }, timeoutMs: 180_000 });
}

/** 读最近一次基准（GET /api/perf/show；没跑过返回 null）。 */
export function fetchLast(): Promise<PerfReport | null> {
  return api('/api/perf/show');
}
