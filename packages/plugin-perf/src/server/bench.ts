// CLI 启动基准（#341 从 src/modules/perf/service.ts 移植为插件实现）：
// spawn 真实 CLI 计 wall time（hyperfine 同款口径：预热 + 多次实测，p95 线性插值分位）；
// node 空载作基线，两者 p50 之比即「启动税」倍数。结果只留 serve 进程内存（重启即失、重跑即得）。
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export interface RunStat {
  warmup: number;
  runs: number;
  min: number;
  p50: number;
  p95: number;
  max: number;
  mean: number;
  samples: number[];
}

export interface BenchTarget {
  label: string;
  command: string;
  stat: RunStat;
}

export interface PerfReport {
  measuredAt: string;
  targets: BenchTarget[];
  /** 启动税倍数 = CLI p50 ÷ node 空载 p50（#337 基线 ~30×） */
  taxRatio: number;
  /** #337（2026-12-08）深度拆账存档——静态参考，非本次实测 */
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

const RUN_TIMEOUT_MS = 60_000;
/** routes --json：全模块加载的代表命令（#337：启动税与业务无关，--help 同价） */
const CLI_ARGS = ['bin/kv.mjs', 'routes', '--json'];

/** 开发期开关：基准以仓库根为工作目录（能 spawn bin/kv.mjs）；线上/宿主目录里不可用。 */
export function benchAvailable(): boolean {
  return existsSync(resolve(process.cwd(), 'bin/kv.mjs'));
}

/** #337 深度拆账（temp/perf-337/REPORT.md）的存档快照，面板固定展示作对照 */
const BASELINE = {
  date: '2026-12-08',
  startupTax: '~2.7–3.2s（每条命令固定，与业务无关）',
  nodeIdleMs: 94,
  modules: '542 = 业务 395 + 依赖 147',
  resolveCalls: 1973,
  loadMs: 253,
  bottleneck: 'ESM 逐 specifier 解析定位（getPackageScopeConfig + readFileUtf8），NTFS + Defender 放大每次 syscall',
  topFixes: [
    'handlebars 动态化：只读命令各省 ~85ms（性价比最高、风险最低）',
    '自定义 resolve hook：resolve 调用 1973 → 678（-66%，对症根因）',
    'esbuild 打包：预估启动 ~0.3–0.5s（未实测；动 bin「跑源码」契约，改动面大）',
  ],
};

let last: PerfReport | null = null;

export function lastReport(): PerfReport | null {
  return last;
}

/** 单次运行计时：退出码非 0 / 超时 / spawn 失败都按普通 Error 报（宿主 HTTP 层统一包装） */
function once(execPath: string, args: string[], cwd: string): Promise<number> {
  return new Promise((res, rej) => {
    const t0 = performance.now();
    const child = spawn(execPath, args, { cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    const fail = (why: string) => rej(new Error(`perf 基准运行失败：${why}`));
    const timer = setTimeout(() => {
      child.kill();
      fail(`超时（${RUN_TIMEOUT_MS / 1000}s）`);
    }, RUN_TIMEOUT_MS);
    child.on('error', (e) => fail(e.message));
    child.stderr?.resume();
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code !== 0) return fail(`退出码 ${code}`);
      res(performance.now() - t0);
    });
  });
}

/** 分位用线性插值（hyperfine 口径，#337 REPORT 同款） */
function statOf(warmup: number, samples: number[]): RunStat {
  const s = [...samples].sort((a, b) => a - b);
  if (s.length === 0) throw new Error('perf：无样本');
  const q = (p: number): number => {
    const idx = (s.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return (s[lo] ?? 0) + ((s[hi] ?? s[lo] ?? 0) - (s[lo] ?? 0)) * (idx - lo);
  };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return {
    warmup,
    runs: s.length,
    min: r1(s[0] ?? 0),
    p50: r1(q(0.5)),
    p95: r1(q(0.95)),
    max: r1(s[s.length - 1] ?? 0),
    mean: r1(s.reduce((a, b) => a + b, 0) / s.length),
    samples: s.map((v) => Math.round(v)),
  };
}

export async function runBench(opts: { runs: number; warmup: number }): Promise<PerfReport> {
  const cwd = process.cwd();
  if (!benchAvailable()) {
    throw new Error('找不到 bin/kv.mjs —— perf 基准以仓库根为工作目录，请在仓库根起 serve');
  }
  const { runs, warmup } = opts;
  const bench = async (label: string, args: string[]): Promise<BenchTarget> => {
    for (let i = 0; i < warmup; i++) await once(process.execPath, args, cwd);
    const samples: number[] = [];
    for (let i = 0; i < runs; i++) samples.push(await once(process.execPath, args, cwd));
    return { label, command: `node ${args.map((a) => (a === '' ? '""' : a)).join(' ')}`, stat: statOf(warmup, samples) };
  };
  const cli = await bench('CLI（routes --json，全模块加载）', CLI_ARGS);
  const nodeIdle = await bench('node 空载基线', ['-e', '']);
  const report: PerfReport = {
    measuredAt: new Date().toISOString(),
    targets: [cli, nodeIdle],
    taxRatio: Math.round((cli.stat.p50 / nodeIdle.stat.p50) * 10) / 10,
    baseline: BASELINE,
  };
  last = report;
  return report;
}
