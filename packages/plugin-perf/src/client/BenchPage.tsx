// CLI 性能插件页（#341 从 page/perf/index.tsx 移植）：现场跑一轮启动基准（约 20s），
// 看 p50/p95 与启动税倍数，#337 深度拆账存档作对照。数据全部走插件自有 rpc（status/run）。
import { useEffect, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';

interface RunStat {
  warmup: number;
  runs: number;
  min: number;
  p50: number;
  p95: number;
  max: number;
  mean: number;
  samples: number[];
}

interface BenchTarget {
  label: string;
  command: string;
  stat: RunStat;
}

interface PerfReport {
  measuredAt: string;
  targets: BenchTarget[];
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

/** bench 约 20s，负载重时会超 api 客户端 30s 默认超时（#341 实测教训）——run 显式放宽 */
const RUN_TIMEOUT_MS = 180_000;

/** 单档基准卡：label + 一行大数字 + min/p95 小字 */
function StatCard({ t }: { t: BenchTarget }) {
  return (
    <div className="perf-card">
      <span className="perf-card-label">{t.label}</span>
      <b>{Math.round(t.stat.p50)}<i>ms</i></b>
      <span className="perf-card-sub">min {Math.round(t.stat.min)} · p95 {Math.round(t.stat.p95)} · {t.stat.runs} 次</span>
    </div>
  );
}

export default function BenchPage({ api }: { api: PluginClientApi }) {
  const [report, setReport] = useState<PerfReport | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api.rpc<{ available: boolean; report: PerfReport | null }>('status')
      .then((st) => {
        if (!alive) return;
        if (st.report) setReport(st.report);
        setLoaded(true);
      })
      .catch(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [api]);

  const onRun = () => {
    if (busy) return;
    setBusy(true);
    api.rpc<PerfReport>('run', { runs: 6, warmup: 1 }, { timeoutMs: RUN_TIMEOUT_MS })
      .then((r) => setReport(r))
      .catch((e) => api.toast(`基准失败：${e instanceof Error ? e.message : String(e)}`))
      .finally(() => setBusy(false));
  };

  const cli = report?.targets.find((t) => t.label.startsWith('CLI'));
  const idle = report?.targets.find((t) => t.label.startsWith('node'));

  return (
    <div className="perf-wrap">
      <div className="perf-bar">
        <div>
          <b>CLI 启动基准</b>
          <span className="perf-bar-sub">
            spawn 真实 CLI（bin/kv.mjs routes --json）与 node 空载各 6 次（预热 1 次），p95 线性插值（hyperfine 口径）；约 20 秒
          </span>
        </div>
        <button type="button" className="btn" disabled={busy} onClick={onRun}>
          {busy ? '测量中…（约 20s，勿关页签）' : '跑一轮基准'}
        </button>
      </div>

      {!loaded ? null : !report || !cli || !idle ? (
        <div className="pad muted">还没测过——点右上「跑一轮基准」现场测一次（不写库，结果留在 serve 内存）。</div>
      ) : (
        <>
          <div className="perf-cards">
            <StatCard t={cli} />
            <StatCard t={idle} />
            <div className="perf-card perf-card-tax">
              <span className="perf-card-label">启动税倍数（p50 之比）</span>
              <b>{report.taxRatio}<i>×</i></b>
              <span className="perf-card-sub">#337 基线 ~30×</span>
            </div>
          </div>

          <div className="perf-runs">
            {[cli, idle].map((t) => (
              <div key={t.label} className="perf-run-row">
                <span className="perf-run-label">{t.command}</span>
                <span className="perf-run-ms">{t.stat.samples.map((v) => Math.round(v)).join(' · ')} ms</span>
              </div>
            ))}
            <div className="perf-run-row perf-run-at">测于 {new Date(report.measuredAt).toLocaleString()}</div>
          </div>
        </>
      )}

      {report ? (
        <div className="perf-baseline">
          <b>#337 深度拆账存档（{report.baseline.date}，temp/perf-337/REPORT.md）</b>
          <ul>
            <li>启动税：{report.baseline.startupTax}；node 空载 {report.baseline.nodeIdleMs}ms</li>
            <li>加载规模：{report.baseline.modules} 个模块；resolve 调用 {report.baseline.resolveCalls} 次，load 实读仅 {report.baseline.loadMs}ms</li>
            <li>瓶颈：{report.baseline.bottleneck}</li>
            {report.baseline.topFixes.map((f) => <li key={f}>缓解：{f}</li>)}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
