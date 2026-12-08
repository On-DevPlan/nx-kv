// CLI 性能面板（#341）：现场跑一轮启动基准（spawn 真实 CLI，约 20s），展示 p50/p95/启动税倍数
// 与 #337 深度拆账存档作对照。数据全部来自 perf.run / perf.show（见 api.ts），不读本地文件。
import { useEffect, useState } from 'react';
import { fetchLast, runBench } from './api.js';
import type { PerfReport } from './api.js';
import { useGuard, useToast } from '../../components/toast/index.jsx';
import { useApp } from '../../app-context.jsx';

/** 单档基准卡：label + 一行大数字 + min/p95 小字 */
function StatCard({ t }: { t: { label: string; stat: { p50: number; p95: number; min: number; runs: number } } }) {
  return (
    <div className="perf-card">
      <span className="perf-card-label">{t.label}</span>
      <b>{Math.round(t.stat.p50)}<i>ms</i></b>
      <span className="perf-card-sub">min {Math.round(t.stat.min)} · p95 {Math.round(t.stat.p95)} · {t.stat.runs} 次</span>
    </div>
  );
}

export default function PerfView() {
  const [report, setReport] = useState<PerfReport | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const guard = useGuard();
  const { boot } = useApp();
  const devMode = boot?.perfBench === true;

  useEffect(() => {
    fetchLast().then((r) => { if (r) setReport(r); setLoaded(true); }).catch(() => setLoaded(true));
  }, []);

  const onRun = () => guard(async () => {
    setBusy(true);
    try {
      setReport(await runBench(6));
    } catch (e) {
      toast(`基准失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  });

  const cli = report?.targets.find((t) => t.label.startsWith('CLI'));
  const idle = report?.targets.find((t) => t.label.startsWith('node'));

  return (
    <div className="perf-wrap">
      {!devMode ? (
        <div className="pad muted">
          CLI 性能面板只在<b>开发模式</b>可用——serve 以仓库根为工作目录时才能 spawn 真实 CLI
          （仓库根 <code>node bin/kv.mjs serve</code> 或 <code>pnpm run start</code>）。当前 serve 起在其他目录，面板已隐藏入口；本页仅作占位。
        </div>
      ) : (
        <>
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
        </>
      )}
    </div>
  );
}
