// router 插件设置页（左下角侧栏条目）：决策策略 + 连接配置（baseUrl / model / apiKey）+ 全局节点。
//
// 策略：rule = 纯规则（兜底）；jev = jevmodel.org systemOne；openai = OpenAI 兼容 chat/completions。
// apiKey 只写不读：settingsGet 只给 apiKeySet，输入框留空 = 保持不变。
import { useEffect, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';
import { NodeManager } from './NodeManager.js';
import { DecisionLog } from './DecisionLog.js';

interface Settings {
  strategy: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  apiKeySet: boolean;
}

const DEFAULTS: Settings = { strategy: 'rule', baseUrl: '', model: '', timeoutMs: 3000, apiKeySet: false };

const STRATEGIES: Array<{ id: string; label: string; hint: string; baseUrl: string; model: string }> = [
  { id: 'rule', label: '规则（不联网）', hint: '按优先级：到点→收口；连续两轮自测→外部节点；过 30% 无新提交→独立评审；其余按 check 次数轮转（先剔除上一轮，不是固定顺序）', baseUrl: '', model: '' },
  { id: 'jev', label: 'Jev（systemOne）', hint: '一个 choice 问题，criteria 是候选节点，取概率最大', baseUrl: 'https://jevmodel.org', model: 'jev-small' },
  { id: 'openai', label: 'OpenAI 兼容（chat/completions）', hint: '把节点清单交给模型，要求只回一个节点 key', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
];

export default function RouterSettingsPage({ api }: { api: PluginClientApi }) {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [strategy, setStrategy] = useState('rule');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [timeoutMs, setTimeoutMs] = useState('3000');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const apply = (s: Settings) => {
    const next = { ...DEFAULTS, ...(s || {}) };
    setSettings(next);
    setStrategy(next.strategy || 'rule');
    setBaseUrl(next.baseUrl || '');
    setModel(next.model || '');
    setTimeoutMs(String(next.timeoutMs || 3000));
    setApiKey('');
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      apply(await api.rpc<Settings>('settingsGet'));
    } catch (e) {
      setError(String((e as Error)?.message || e));
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async (patch?: Record<string, unknown>) => {
    setSaving(true);
    setError('');
    setMsg('');
    try {
      const payload: Record<string, unknown> = {
        strategy,
        baseUrl,
        model,
        timeoutMs: Number(timeoutMs),
        ...(patch || {}),
      };
      // apiKey 三态：没输入（空串且没有显式 patch）= 不传，保持原值。
      if (apiKey.trim()) payload.apiKey = apiKey.trim();
      if (patch && 'apiKey' in patch) payload.apiKey = patch.apiKey;
      apply(await api.rpc<Settings>('settingsSave', payload));
      setMsg('已保存');
    } catch (e) {
      setError(String((e as Error)?.message || e));
    }
    setSaving(false);
  };

  const hinted = STRATEGIES.find((s) => s.id === strategy);

  return (
    <div className="pr-root pr-settings">
      <div className="pr-title">时间目标路由（router）</div>
      <div className="pr-sub">
        每轮 <code>timegoal check</code> 后宿主经 <code>prompt-plug-hook</code> 调本插件；插件从
        <b> 本仓库的路由节点 </b>里选一个（规则或模型），把 <code>rt.route</code> 与本轮提示词渲染进
        timecheck-oncheck 的「本轮路由」块。节点在这里管全局的，任务编辑页底部的「路由」dock 管该仓库自己的。
      </div>

      {error && <div className="pr-err">{error}</div>}
      {loading ? (
        <div className="pr-empty">加载中…</div>
      ) : (
        <div className="pr-form">
          <label className="pr-field">
            <span>决策策略</span>
            <select className="pr-input" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
              {STRATEGIES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            {hinted?.hint && <span className="pr-meta-line">{hinted.hint}</span>}
          </label>

          {strategy !== 'rule' && (
            <>
              <label className="pr-field">
                <span>Base URL（{strategy === 'jev' ? 'Jev：https://jevmodel.org' : 'OpenAI 兼容：https://api.openai.com/v1'}；留空用默认）</span>
                <input
                  className="pr-input"
                  value={baseUrl}
                  placeholder={hinted?.baseUrl || ''}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
              </label>
              <label className="pr-field">
                <span>Model（留空用默认 {hinted?.model || ''}）</span>
                <input className="pr-input" value={model} placeholder={hinted?.model || ''} onChange={(e) => setModel(e.target.value)} />
              </label>
              <label className="pr-field">
                <span>
                  API Key{settings.apiKeySet ? '（已设置；留空 = 保持不变）' : '（未设置）'}
                </span>
                <input
                  className="pr-input"
                  type="password"
                  value={apiKey}
                  placeholder={settings.apiKeySet ? '••••••（留空不改）' : 'sk-...'}
                  onChange={(e) => setApiKey(e.target.value)}
                />
              </label>
              <label className="pr-field">
                <span>模型超时（毫秒，300 ~ 4000；hook 总线单次预算 5s）</span>
                <input
                  className="pr-input"
                  type="number"
                  min={300}
                  max={4000}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(e.target.value)}
                />
              </label>
            </>
          )}

          <div className="pr-actions">
            <button className="pr-btn" onClick={() => void save()} disabled={saving}>
              {saving ? '保存中…' : '保存'}
            </button>
            {settings.apiKeySet && (
              <button className="pr-btn pr-btn-ghost" onClick={() => void save({ apiKey: '' })} disabled={saving}>
                清空 API Key
              </button>
            )}
            <button className="pr-btn pr-btn-ghost" onClick={() => void load()}>
              重新读取
            </button>
            {msg && <span className="pr-ok">{msg}</span>}
          </div>
          <div className="pr-meta-line">
            {strategy === 'rule'
              ? `当前：${hinted?.label} · 不调模型（地址 / key / 超时只在 jev / openai 策略下生效）`
              : `当前：${hinted?.label} · ${settings.baseUrl || hinted?.baseUrl || '（默认地址）'} · ${
                  settings.model || hinted?.model || '（默认模型）'
                } · key ${settings.apiKeySet ? '已设' : '未设'} · 超时 ${settings.timeoutMs}ms`}
          </div>
        </div>
      )}

      <NodeManager
        api={api}
        repoKey=""
        title="全局路由节点"
        hint="所有仓库共用的兜底节点（某仓库自己没有节点时用它）。「性质」决定规则策略怎么调度：连续自测会被切到「外部证据」类；全部停用 = 关闭路由（本轮不注入指令）。"
      />

      <DecisionLog api={api} />
    </div>
  );
}
