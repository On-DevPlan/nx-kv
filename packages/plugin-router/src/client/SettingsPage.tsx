// router 插件设置页（左下角侧栏条目）：决策策略 + 连接配置（baseUrl / model / apiKey）+ 全局节点。
//
// 策略：rule = 纯规则（兜底）；jev = jevmodel.org systemOne；openai = OpenAI 兼容 chat/completions。
// apiKey 只写不读：settingsGet 只给 apiKeySet，输入框留空 = 保持不变。
// 解说一律收进 ⓘ 悬浮提示（InfoDot），页面只留字段名与状态。
import { useEffect, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';
import { InfoDot } from './InfoDot.js';
import { NodeManager } from './NodeManager.js';
import { DecisionLog } from './DecisionLog.js';

interface Settings {
  strategy: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  apiKeySet: boolean;
}

interface ProbeResult {
  ok: boolean;
  latencyMs: number;
  error: string;
}

const DEFAULTS: Settings = { strategy: 'rule', baseUrl: '', model: '', timeoutMs: 8000, apiKeySet: false };

const STRATEGIES: Array<{ id: string; label: string; hint: string; baseUrl: string; model: string }> = [
  {
    id: 'rule',
    label: '规则（不联网）',
    hint: '按优先级：到点→收口；连续两轮自测→外部节点；过 30% 无新提交→独立评审；其余按 check 次数轮转（先剔除上一轮，不是固定顺序）。总结里的自测关键词靠正则匹配。',
    baseUrl: '',
    model: '',
  },
  {
    id: 'jev',
    label: 'Jev（systemOne）',
    hint: '一个 choice 问题，criteria 是候选节点，取概率最大。地址默认 https://jevmodel.org，接口 POST /v1/systemone。',
    baseUrl: 'https://jevmodel.org',
    model: 'jev-small',
  },
  {
    id: 'openai',
    label: 'OpenAI 兼容（chat/completions）',
    hint: '把节点清单交给模型，要求只回一个节点 key。默认 https://api.openai.com/v1。',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
];

const TITLE_TIP =
  '每轮 timegoal check 后宿主经 prompt-plug-hook 调本插件；插件从本仓库的路由节点里选一个（规则或模型），把 rt.route 与本轮提示词渲染进 timecheck-oncheck 的「本轮路由」块。这里管全局节点，任务编辑页底部「路由」dock 管该仓库自己的。';

export default function RouterSettingsPage({ api }: { api: PluginClientApi }) {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [strategy, setStrategy] = useState('rule');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [timeoutMs, setTimeoutMs] = useState('8000');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const apply = (s: Settings) => {
    const next = { ...DEFAULTS, ...(s || {}) };
    setSettings(next);
    setStrategy(next.strategy || 'rule');
    setBaseUrl(next.baseUrl || '');
    setModel(next.model || '');
    setTimeoutMs(String(next.timeoutMs || 8000));
    setApiKey('');
    setProbe(null);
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

  const runProbe = async () => {
    setProbing(true);
    setProbe(null);
    try {
      // 用表单当前值测（未保存也能测）；apiKey 留空 = 沿用已存的。
      const res = await api.rpc<ProbeResult>('probeModel', {
        strategy,
        baseUrl,
        model,
        apiKey: apiKey.trim(),
        timeoutMs: Number(timeoutMs),
      });
      setProbe(res);
    } catch (e) {
      setProbe({ ok: false, latencyMs: 0, error: String((e as Error)?.message || e) });
    }
    setProbing(false);
  };

  // 改了任一连接配置就把上次探测结论清掉，避免旧结论挂在新地址下面
  const touchProbe = () => setProbe(null);

  const hinted = STRATEGIES.find((s) => s.id === strategy);

  return (
    <div className="pr-root pr-settings">
      <div className="pr-title-row">
        <div className="pr-title">时间目标路由（router）</div>
        <InfoDot tip={TITLE_TIP} label="router 插件说明" />
      </div>

      {error && <div className="pr-err">{error}</div>}
      {loading ? (
        <div className="pr-empty">加载中…</div>
      ) : (
        <div className="pr-form">
          <label className="pr-field">
            <span>
              决策策略
              <InfoDot tip={hinted?.hint || ''} label="决策策略说明" />
            </span>
            <select className="pr-input" value={strategy} onChange={(e) => { setStrategy(e.target.value); touchProbe(); }}>
              {STRATEGIES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          {strategy !== 'rule' && (
            <>
              <label className="pr-field">
                <span>
                  Base URL
                  <InfoDot
                    tip={`${strategy === 'jev' ? 'Jev 默认 https://jevmodel.org' : 'OpenAI 兼容默认 https://api.openai.com/v1'}；留空用默认；必须是 http(s) 地址`}
                    label="Base URL 说明"
                  />
                </span>
                <input
                  className="pr-input"
                  value={baseUrl}
                  placeholder={hinted?.baseUrl || ''}
                  onChange={(e) => { setBaseUrl(e.target.value); touchProbe(); }}
                />
              </label>
              <label className="pr-field">
                <span>
                  Model
                  <InfoDot tip={`留空用默认 ${hinted?.model || ''}`} label="Model 说明" />
                </span>
                <input className="pr-input" value={model} placeholder={hinted?.model || ''} onChange={(e) => { setModel(e.target.value); touchProbe(); }} />
              </label>
              <label className="pr-field">
                <span>
                  API Key
                  <InfoDot
                    tip={
                      settings.apiKeySet
                        ? '已设置：输入框留空 = 保持不变；填入新值并保存才覆盖'
                        : '未设置：填入 key 后保存（只写不读，接口不回显原文）'
                    }
                    label="API Key 说明"
                  />
                  <span className={`pr-badge${settings.apiKeySet ? ' pr-badge-ok' : ''}`}>
                    {settings.apiKeySet ? '已设置' : '未设置'}
                  </span>
                </span>
                <input
                  className="pr-input"
                  type="password"
                  value={apiKey}
                  placeholder={settings.apiKeySet ? '••••••（留空不改）' : 'sk-...'}
                  onChange={(e) => { setApiKey(e.target.value); touchProbe(); }}
                />
              </label>
              <label className="pr-field">
                <span>
                  超时（毫秒）
                  <InfoDot tip="300 ~ 15000；默认 8000（与 nx-sk 的 Jev 默认一致；真机 jev-latest 1.4~6.9s）。超过它本轮路由会被放弃、回落规则。" label="超时说明" />
                </span>
                <input
                  className="pr-input"
                  type="number"
                  min={300}
                  max={15000}
                  value={timeoutMs}
                  onChange={(e) => { setTimeoutMs(e.target.value); touchProbe(); }}
                />
              </label>
            </>
          )}

          <div className="pr-actions">
            <button className="pr-btn" onClick={() => void save()} disabled={saving}>
              {saving ? '保存中…' : '保存'}
            </button>
            {strategy !== 'rule' && (
              <button
                className="pr-btn pr-btn-ghost"
                onClick={() => void runProbe()}
                disabled={probing || saving}
                title="按当前表单里的地址 / 模型 / key 发一次最小请求，验证模型是否连通（不会保存设置）"
              >
                {probing ? '测试中…' : '测试连通'}
              </button>
            )}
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
          {probe && (
            <div className={probe.ok ? 'pr-ok pr-probe' : 'pr-err pr-probe'}>
              {probe.ok
                ? `模型连通 ✓ ${probe.latencyMs}ms${
                    probe.latencyMs > Number(timeoutMs) ? `（超过路由超时 ${timeoutMs}ms，实际路由会被掐断）` : ''
                  }`
                : `模型不通：${probe.error || '未知错误'}`}
            </div>
          )}
          <div className="pr-meta-line">
            {strategy === 'rule'
              ? `当前：${hinted?.label}`
              : `当前：${hinted?.label} · ${settings.baseUrl || hinted?.baseUrl || '默认地址'} · ${
                  settings.model || hinted?.model || '默认模型'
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
