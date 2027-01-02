// 路由节点管理器：一处实现，任务页 dock（repo 级）与设置页（全局，repoKey=''）共用。
//
// 节点就是「一种本轮可以做的推进路线」：key 进 rt.route.id，directive/prompt 进本轮提示词，
// forbid 是本轮禁止项，kind 决定规则策略怎么用它（external / internal / consolidate）。
import { useEffect, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';

export interface RouterNode {
  id: number;
  repoKey: string;
  key: string;
  label: string;
  description: string;
  directive: string;
  forbid: string[];
  prompt: string;
  kind: string;
  enabled: boolean;
  position: number;
}

const KINDS: Array<{ id: string; label: string; hint: string }> = [
  { id: 'auto', label: '自动', hint: '按 key 推断（review/research/probe → 外部；consolidate → 收口）' },
  { id: 'external', label: '外部证据', hint: '连续自测时会被优先切到这里' },
  { id: 'internal', label: '内部打磨', hint: '性能 / 重构 / 测试等' },
  { id: 'consolidate', label: '收口', hint: '到点后选它' },
];

interface Draft {
  id?: number;
  key: string;
  label: string;
  description: string;
  directive: string;
  prompt: string;
  forbidText: string;
  kind: string;
  enabled: boolean;
}

const EMPTY: Draft = {
  key: '',
  label: '',
  description: '',
  directive: '',
  prompt: '',
  forbidText: '',
  kind: 'auto',
  enabled: true,
};

function draftOf(node: RouterNode): Draft {
  return {
    id: node.id,
    key: node.key,
    label: node.label,
    description: node.description,
    directive: node.directive,
    prompt: node.prompt,
    forbidText: node.forbid.join('\n'),
    kind: node.kind || 'auto',
    enabled: node.enabled,
  };
}

export function NodeManager({
  api,
  repoKey,
  title,
  hint,
  compact = false,
}: {
  api: PluginClientApi;
  repoKey: string;
  title: string;
  hint: string;
  /** 任务 dock 里用：行更紧、说明单行截断（dock 默认高度装不下完整表格）。 */
  compact?: boolean;
}) {
  const [nodes, setNodes] = useState<RouterNode[]>([]);
  const [source, setSource] = useState<'db' | 'default'>('default');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.rpc<{ nodes?: RouterNode[]; source?: 'db' | 'default' }>('nodesList', { repoKey });
      setNodes(Array.isArray(res?.nodes) ? res.nodes : []);
      setSource(res?.source === 'db' ? 'db' : 'default');
    } catch (e) {
      setError(String((e as Error)?.message || e));
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, [repoKey]);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    setMsg('');
    try {
      // 首次写入前先把出厂默认落库：库里一有行，UI 与决策都只认库内行——
      // 不补这一步，「新增一个节点」会把内存里的 7 个默认静默替换掉。
      let seededCount = 0;
      if (!draft.id && source === 'default') {
        const seeded = await api.rpc<{ added?: number }>('nodesSeed', { repoKey });
        seededCount = Number(seeded?.added) || 0;
      }
      await api.rpc('nodesSave', {
        repoKey,
        node: {
          ...(draft.id ? { id: draft.id } : {}),
          key: draft.key,
          label: draft.label,
          description: draft.description,
          directive: draft.directive,
          prompt: draft.prompt,
          forbid: draft.forbidText.split('\n').map((s) => s.trim()).filter(Boolean),
          kind: draft.kind,
          enabled: draft.enabled,
        },
      });
      setMsg(seededCount ? `已保存（同时把 ${seededCount} 个出厂默认节点写入本库，可删除）` : '已保存');
      setDraft(null);
      await load();
    } catch (e) {
      setError(String((e as Error)?.message || e));
    }
    setBusy(false);
  };

  const remove = async (node: RouterNode) => {
    setBusy(true);
    setError('');
    try {
      await api.rpc('nodesDelete', { repoKey, id: node.id });
      await load();
    } catch (e) {
      setError(String((e as Error)?.message || e));
    }
    setBusy(false);
  };

  const seed = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api.rpc<{ added?: number; nodes?: RouterNode[] }>('nodesSeed', { repoKey });
      setMsg(`已铺开 ${Number(res?.added) || 0} 个默认节点`);
      setNodes(Array.isArray(res?.nodes) ? res.nodes : []);
      setSource('db');
    } catch (e) {
      setError(String((e as Error)?.message || e));
    }
    setBusy(false);
  };

  return (
    <div className="pr-nodes">
      <div className="pr-nodes-head">
        <div>
          <div className="pr-section-title">{title}</div>
          <div className="pr-sub">{hint}</div>
        </div>
        <div className="pr-actions">
          <button className="pr-btn" onClick={() => setDraft({ ...EMPTY })} disabled={busy}>
            新增节点
          </button>
          <button className="pr-btn pr-btn-ghost" onClick={() => void seed()} disabled={busy}>
            铺开默认节点
          </button>
          <button className="pr-btn pr-btn-ghost" onClick={() => void load()} disabled={busy || loading}>
            刷新
          </button>
        </div>
      </div>

      {error && <div className="pr-err">{error}</div>}
      {msg && <div className="pr-ok">{msg}</div>}
      {source === 'default' && !loading && (
        <div className="pr-hint">
          当前用的是出厂默认节点（只在内存里，不落库）。要改就「铺开默认节点」把它们写进{repoKey ? '本仓库' : '全局节点'}，或直接新增自己的节点。
        </div>
      )}

      {loading ? (
        <div className="pr-empty">加载中…</div>
      ) : nodes.length === 0 ? (
        <div className="pr-empty">还没有节点——新增一个，或铺开默认节点。</div>
      ) : (
        <table className={`pr-table pr-node-table${compact ? ' pr-table-compact' : ''}`}>
          <thead>
            <tr>
              <th>key</th>
              <th>名称</th>
              <th>性质</th>
              <th>启用</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {nodes.map((n) => (
              <tr key={`${n.repoKey}:${n.id}:${n.key}`}>
                <td className="pr-code">{n.key}</td>
                <td>
                  <div>{n.label}</div>
                  <div className={`pr-meta${compact ? ' pr-meta-1line' : ''}`}>{n.description || '（无说明）'}</div>
                </td>
                <td>{KINDS.find((k) => k.id === (n.kind || 'auto'))?.label || n.kind}</td>
                <td>{n.enabled ? '是' : '否'}</td>
                <td className="pr-row-actions">
                  <button className="pr-link" onClick={() => setDraft(draftOf(n))}>
                    编辑
                  </button>
                  {n.id > 0 && (
                    <button className="pr-link pr-danger" onClick={() => void remove(n)} disabled={busy}>
                      删除
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {draft && (
        <div className="pr-editor">
          <div className="pr-section-title">{draft.id ? `编辑节点：${draft.key}` : '新增节点'}</div>
          <div className="pr-grid">
            <label className="pr-field">
              <span>key（进 rt.route.id；小写字母/数字/_/-）</span>
              <input
                className="pr-input"
                value={draft.key}
                disabled={!!draft.id}
                onChange={(e) => setDraft({ ...draft, key: e.target.value })}
              />
            </label>
            <label className="pr-field">
              <span>名称</span>
              <input className="pr-input" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            </label>
            <label className="pr-field">
              <span>性质（规则策略据此分类）</span>
              <select className="pr-input" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
                {KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
              {KINDS.find((k) => k.id === draft.kind)?.hint && (
                <span className="pr-meta-line">{KINDS.find((k) => k.id === draft.kind)?.hint}</span>
              )}
            </label>
            <label className="pr-field pr-check">
              <span>启用</span>
              <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
            </label>
          </div>
          <label className="pr-field">
            <span>一句话说明（给模型决策看）</span>
            <input
              className="pr-input"
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          <label className="pr-field">
            <span>本轮指令 directive（进提示词）</span>
            <textarea
              className="pr-input pr-area"
              rows={3}
              value={draft.directive}
              onChange={(e) => setDraft({ ...draft, directive: e.target.value })}
            />
          </label>
          <label className="pr-field">
            <span>附加提示词（可省，追加在指令后）</span>
            <textarea
              className="pr-input pr-area"
              rows={3}
              value={draft.prompt}
              onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
            />
          </label>
          <label className="pr-field">
            <span>本轮禁止项（一行一条）</span>
            <textarea
              className="pr-input pr-area"
              rows={3}
              value={draft.forbidText}
              onChange={(e) => setDraft({ ...draft, forbidText: e.target.value })}
            />
          </label>
          <div className="pr-actions">
            <button className="pr-btn" onClick={() => void save()} disabled={busy}>
              {busy ? '保存中…' : '保存'}
            </button>
            <button className="pr-btn pr-btn-ghost" onClick={() => setDraft(null)}>
              取消
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
