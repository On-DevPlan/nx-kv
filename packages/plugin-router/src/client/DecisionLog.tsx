// 设置页的「决策日志」：跨任务最近的 router 决策 + 概览统计 + 单条完整输入上下文。
//
// 目的：让决策可以**量化与优化**——每条日志带当时的 task/goal/check/evidence/候选节点/
// 策略/耗时/模型失败原因，以及下一轮回写的「有没有新证据」。点开一条能看到完整 JSON。
import { useEffect, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';
import { InfoDot } from './InfoDot.js';

interface Decision {
  id: number;
  taskId: number;
  at: number;
  checkCount: number;
  route: string;
  reason: string;
  source: string;
  strategy: string;
  nodesSource: string;
  repoKey: string;
  candidates: string[];
  latencyMs: number;
  modelError: string;
  evidenceHead: string;
  evidenceChanged: number;
  /** 输出上下文：router 动态拼出来的完整 rt.prompt 文本（写进本轮提示词的整段） */
  prompt: string;
  contextJson: string;
  outcomeJson: string;
}

interface Stats {
  total: number;
  byRoute: Array<{ route: string; count: number }>;
  bySource: Array<{ source: string; count: number }>;
  modelErrors: number;
  withOutcome: number;
  outcomeImproved: number;
}

const EMPTY_STATS: Stats = { total: 0, byRoute: [], bySource: [], modelErrors: 0, withOutcome: 0, outcomeImproved: 0 };
const SOURCE_LABEL: Record<string, string> = { rule: '规则', jev: 'Jev', openai: '模型' };
/** 节点来源：db=本仓库自己的节点，global=全局兜底，default=出厂默认（只在内存里）。 */
const NODES_SOURCE_LABEL: Record<string, string> = {
  db: '本仓库节点',
  global: '全局节点',
  default: '出厂默认（未落库）',
};

function fmtTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return json || null;
  }
}

function outcomeOf(json: string): { progressed?: boolean; nextSummary?: string } | null {
  const v = parsed(json);
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as { progressed?: boolean; nextSummary?: string }) : null;
}

export function DecisionLog({ api, repoKey = '' }: { api: PluginClientApi; repoKey?: string }) {
  const [rows, setRows] = useState<Decision[]>([]);
  const [stats, setStats] = useState<Stats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(0);
  const [filter, setFilter] = useState(repoKey);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.rpc<{ stats?: Stats; decisions?: Decision[] }>('decisionsRecent', {
        repoKey: filter.trim(),
        limit: 30,
      });
      setStats({ ...EMPTY_STATS, ...(res?.stats || {}) });
      setRows(Array.isArray(res?.decisions) ? res.decisions : []);
    } catch (e) {
      setError(String((e as Error)?.message || e));
    }
    setLoading(false);
  };

  useEffect(() => {
    setFilter(repoKey);
    void load();
  }, [repoKey]);

  return (
    <div className="pr-nodes">
      <div className="pr-nodes-head">
        <div className="pr-title-row">
          <div className="pr-section-title">决策日志</div>
          <InfoDot
            tip="每次 timecheck 的输入上下文（原始任务 / 之前反馈 / 本轮反馈）、输出的完整提示词、耗时与下一轮结果。点一行展开；可按仓库 key 过滤。"
            label="决策日志说明"
          />
        </div>
        <div className="pr-actions">
          <input
            className="pr-input pr-input-inline"
            value={filter}
            placeholder="按仓库 key 过滤（留空 = 全部）"
            onChange={(e) => setFilter(e.target.value)}
          />
          <button className="pr-btn pr-btn-ghost" onClick={() => void load()} disabled={loading}>
            {loading ? '加载中…' : '刷新'}
          </button>
        </div>
      </div>

      {error && <div className="pr-err">{error}</div>}

      <div className="pr-stats">
        <span className="pr-stat">
          共 <b>{stats.total}</b> 条
        </span>
        {stats.bySource.map((s) => (
          <span key={s.source} className="pr-stat">
            {SOURCE_LABEL[s.source] || s.source} <b>{s.count}</b>
          </span>
        ))}
        <span className="pr-stat">
          有结果回写 <b>{stats.withOutcome}</b>
        </span>
        <span className="pr-stat">
          其中推进 <b>{stats.outcomeImproved}</b>
        </span>
        {stats.modelErrors > 0 && (
          <span className="pr-stat pr-stat-warn">
            模型失败 <b>{stats.modelErrors}</b>
          </span>
        )}
      </div>

      {!loading && !rows.length && !error && (
        <div className="pr-empty">还没有决策记录（带时间目标的任务跑一次 timegoal check 就有了）。</div>
      )}

      <ul className="pr-list">
        {rows.map((r) => {
          const outcome = outcomeOf(r.outcomeJson);
          const open = openId === r.id;
          return (
            <li key={r.id} className="pr-item">
              <div className="pr-row">
                <button className="pr-link pr-link-route" onClick={() => setOpenId(open ? 0 : r.id)}>
                  {open ? '▾' : '▸'} {r.route}
                </button>
                <span className="pr-meta">
                  任务 #{r.taskId} · check #{r.checkCount} · {SOURCE_LABEL[r.source] || r.source}
                  {r.strategy && r.strategy !== r.source ? `（策略 ${r.strategy}）` : ''} · {fmtTime(r.at)}
                  {r.latencyMs > 0 ? ` · ${r.latencyMs}ms` : ''}
                  {r.repoKey ? ` · 仓库 ${r.repoKey}` : ''}
                </span>
                {outcome && (
                  <span className={`pr-badge ${outcome.progressed ? 'pr-badge-ok' : 'pr-badge-warn'}`}>
                    {outcome.progressed ? '之后有推进' : '之后无新证据'}
                  </span>
                )}
                {r.modelError && <span className="pr-badge pr-badge-warn">模型失败</span>}
              </div>
              <div className="pr-reason">{r.reason}</div>
              {open && (
                <div className="pr-detail">
                  <div className="pr-meta-line">
                    候选：{r.candidates.join(' / ') || '（无）'} · 节点来源：
                    {NODES_SOURCE_LABEL[r.nodesSource] || r.nodesSource || '-'} · 证据 HEAD：
                    {r.evidenceHead || '（无）'}（{r.evidenceChanged} 个变更文件）
                  </div>
                  {r.modelError && <div className="pr-err">模型失败原因：{r.modelError}</div>}
                  {outcome?.nextSummary && <div className="pr-detail-line">下一轮自报：{outcome.nextSummary}</div>}
                  <div className="pr-detail-title">输入上下文</div>
                  <pre className="pr-json">{JSON.stringify(parsed(r.contextJson), null, 2)}</pre>
                  <div className="pr-detail-title">输出上下文（完整提示词）</div>
                  <pre className="pr-json pr-prompt">{r.prompt || '（无）'}</pre>
                  {r.outcomeJson && (
                    <>
                      <div className="pr-detail-title">下一轮回写的结果</div>
                      <pre className="pr-json">{JSON.stringify(parsed(r.outcomeJson), null, 2)}</pre>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
