// 任务编辑页底部 dock 的「路由」面板：先看本任务的决策流水，节点管理折在下面。
//
// 顺序是刻意的：dock 默认高度只够一屏，任务页最该先看的是「本轮选了什么、为什么」；
// 节点管理是低频维护动作，放进默认收起的 <details>（展开后与设置页共用 NodeManager）。
import { useEffect, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';
import { NodeManager } from './NodeManager.js';

interface Decision {
  id: number;
  at: number;
  checkCount: number;
  route: string;
  reason: string;
  source: string;
  strategy: string;
  directive: string;
  forbid: string[];
  latencyMs: number;
  modelError: string;
  /** 输出上下文：router 动态拼出来的完整 rt.prompt 文本 */
  prompt: string;
  contextJson: string;
  outcomeJson: string;
}

const SOURCE_LABEL: Record<string, string> = {
  rule: '规则',
  jev: 'Jev',
  openai: '模型',
};

function fmtTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function pickJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw || '（无）';
  }
}

function progressedOf(outcomeJson: string): boolean | null {
  try {
    const v = JSON.parse(outcomeJson);
    return typeof v?.progressed === 'boolean' ? v.progressed : null;
  } catch {
    return null;
  }
}

export default function RouterDockPanel({ api }: { api: PluginClientApi }) {
  const taskId = String(api.ctx.location?.taskId || '');
  const repoKey = String(api.ctx.repoKey || '');
  const [rows, setRows] = useState<Decision[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(0);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.rpc<{ decisions?: Decision[] }>('decisions', { taskId, limit: 20 });
      setRows(Array.isArray(res?.decisions) ? res.decisions : []);
    } catch (e) {
      setError(String((e as Error)?.message || e));
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, [taskId]);

  return (
    <div className="pr-root">
      <div className="pr-head">
        <div>
          <div className="pr-title">本轮路由</div>
          <div className="pr-sub">每次 timecheck 由 router 插件选一个节点，节点内容写进本轮提示词。</div>
        </div>
        <button className="pr-btn" onClick={() => void load()} disabled={loading}>
          {loading ? '加载中…' : '刷新'}
        </button>
      </div>
      {error && <div className="pr-err">{error}</div>}
      {!loading && !rows.length && !error && (
        <div className="pr-empty">本任务还没有路由决策（带时间目标的任务在第一次 timegoal check 后出现）。</div>
      )}
      <ul className="pr-list">
        {rows.map((r) => {
          const progressed = progressedOf(r.outcomeJson);
          const open = openId === r.id;
          return (
            <li key={r.id} className="pr-item">
              <div className="pr-row">
                <button className="pr-link pr-link-route" onClick={() => setOpenId(open ? 0 : r.id)}>
                  {open ? '▾' : '▸'} {r.route}
                </button>
                <span className="pr-meta">
                  check #{r.checkCount} · {SOURCE_LABEL[r.source] || r.source}
                  {r.strategy && r.strategy !== r.source ? `（策略 ${r.strategy}）` : ''} · {fmtTime(r.at)}
                  {r.latencyMs > 0 ? ` · ${r.latencyMs}ms` : ''}
                </span>
                {progressed !== null && (
                  <span className={`pr-badge ${progressed ? 'pr-badge-ok' : 'pr-badge-warn'}`}>
                    {progressed ? '之后有推进' : '之后无新证据'}
                  </span>
                )}
                {r.modelError && <span className="pr-badge pr-badge-warn">模型失败</span>}
              </div>
              <div className="pr-reason">{r.reason}</div>
              <div className="pr-directive">{r.directive}</div>
              {r.forbid.length > 0 && <div className="pr-forbid">禁止：{r.forbid.join('；')}</div>}
              {open && (
                <div className="pr-detail">
                  {r.modelError && <div className="pr-err">模型失败原因：{r.modelError}</div>}
                  <div className="pr-detail-title">输入上下文</div>
                  <pre className="pr-json">{pickJson(r.contextJson)}</pre>
                  <div className="pr-detail-title">输出上下文（完整提示词）</div>
                  <pre className="pr-json pr-prompt">{r.prompt || '（无）'}</pre>
                  {r.outcomeJson && (
                    <>
                      <div className="pr-detail-title">下一轮回写的结果</div>
                      <pre className="pr-json">{pickJson(r.outcomeJson)}</pre>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <details className="pr-fold">
        <summary>
          本仓库路由节点{repoKey ? `（${repoKey}）` : '（未识别仓库，等同全局）'}
        </summary>
        <NodeManager
          api={api}
          repoKey={repoKey}
          compact
          title="本仓库路由节点"
          hint="本任务每轮从这些节点里选一个。本仓库没有自己的节点时用全局节点；全部停用 = 关闭路由（本轮不注入指令）。"
        />
      </details>
    </div>
  );
}
