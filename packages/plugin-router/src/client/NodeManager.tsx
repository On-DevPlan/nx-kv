// 路由节点管理器：一处实现，任务页 dock（repo 级）与设置页（全局，repoKey=''）共用。
//
// 节点 = 「一种本轮可以做的推进路线」：key 进 rt.route.id，directive/prompt 进本轮提示词，
// forbid 是本轮禁止项，kind 决定规则策略怎么用它（external / internal / consolidate）。
//
// 出厂默认只在内存里（读路径不写库）；用户第一次编辑或切换启用时，默认节点才一起落库
// ——没有单独的「写入默认」按钮：编辑或切换启用任意一行时，默认会一起落库。
import { useEffect, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';
import { InfoDot } from './InfoDot.js';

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
  /** 只有「新增节点」为真；编辑已有行（含内存里的出厂默认）时 key 不可改。 */
  isNew?: boolean;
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
  isNew: true,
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
    isNew: false,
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
      // 内存里的出厂默认还没落库：先落库，再按 key 认回行 id——
      // 不认回的话，「编辑某个默认节点」会走新增分支撞上同 key（key 已存在）。
      let id = draft.id;
      let seededCount = 0;
      if (source === 'default') {
        const seeded = await api.rpc<{ added?: number }>('nodesSeed', { repoKey });
        seededCount = Number(seeded?.added) || 0;
        if (!id) {
          const res = await api.rpc<{ nodes?: RouterNode[] }>('nodesList', { repoKey });
          id = (res?.nodes || []).find((x) => x.key === draft.key)?.id;
        }
      }
      await api.rpc('nodesSave', {
        repoKey,
        node: {
          ...(id ? { id } : {}),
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
      setMsg(seededCount ? `已保存（${seededCount} 个出厂默认节点一并写入本库，可停用或删除）` : '已保存');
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

  /** 启用 / 停用一行；内存里的出厂默认先落库再翻（一次点击完成）。 */
  const toggle = async (node: RouterNode) => {
    setBusy(true);
    setError('');
    setMsg('');
    try {
      let id = node.id;
      if (id <= 0) {
        const seeded = await api.rpc<{ added?: number }>('nodesSeed', { repoKey });
        const res = await api.rpc<{ nodes?: RouterNode[] }>('nodesList', { repoKey });
        const hit = (res?.nodes || []).find((x) => x.key === node.key);
        if (!hit || hit.id <= 0) throw new Error(`出厂默认落库后找不到节点 ${node.key}`);
        id = hit.id;
        if (Number(seeded?.added)) setMsg(`已把 ${Number(seeded?.added)} 个出厂默认节点写入本库`);
      }
      await api.rpc('nodesSave', {
        repoKey,
        node: {
          id,
          key: node.key,
          label: node.label,
          description: node.description,
          directive: node.directive,
          prompt: node.prompt,
          forbid: node.forbid,
          kind: node.kind,
          enabled: !node.enabled,
        },
      });
      await load();
    } catch (e) {
      setError(String((e as Error)?.message || e));
    }
    setBusy(false);
  };

  // 性质说明做成独立一行（放进网格会撑高那一列，把整行输入框顶歪）。
  const kindHint = KINDS.find((k) => k.id === (draft?.kind || 'auto'))?.hint || '';

  return (
    <div className="pr-nodes">
      <div className="pr-nodes-head">
        <div className="pr-title-row">
          {title ? <div className="pr-section-title">{title}</div> : null}
          <InfoDot tip={hint} label={`${title || '路由节点'}说明`} />
          {source === 'default' && !loading ? (
            <>
              <span className="pr-badge pr-badge-warn">出厂默认（未落库）</span>
              <InfoDot
                tip={`编辑或切换启用任意一行时，这些出厂默认会一起写进${repoKey ? '本仓库' : '全局'}节点（之后可停用 / 删除）。`}
                label="出厂默认节点说明"
              />
            </>
          ) : null}
        </div>
        <div className="pr-actions">
          <button className="pr-btn" onClick={() => setDraft({ ...EMPTY })} disabled={busy}>
            新增节点
          </button>
          <button className="pr-btn pr-btn-ghost" onClick={() => void load()} disabled={busy || loading}>
            刷新
          </button>
        </div>
      </div>

      {error && <div className="pr-err">{error}</div>}
      {msg && <div className="pr-ok">{msg}</div>}
      {/* 编辑器紧跟按钮（不再落到整张表下面） */}
      {draft && (
        <div className="pr-editor">
          <div className="pr-editor-head">
            <div className="pr-section-title">{draft.id ? `编辑节点：${draft.key}` : '新增节点'}</div>
            <div className="pr-enabled">
              <span>启用</span>
              <button
                type="button"
                role="switch"
                aria-checked={draft.enabled}
                className={`pr-switch${draft.enabled ? ' is-on' : ''}`}
                title={draft.enabled ? '保存后参与路由' : '保存后不参与路由'}
                onClick={() => setDraft({ ...draft, enabled: !draft.enabled })}
              >
                <span className="pr-switch-dot" />
              </button>
            </div>
          </div>
          <div className="pr-grid">
            <label className="pr-field">
              <span>
                key
                <InfoDot tip="进 rt.route.id；只能小写字母 / 数字 / _ / -；编辑已有节点时不可改" label="key 说明" />
              </span>
              <input
                className="pr-input"
                value={draft.key}
                disabled={!draft.isNew}
                onChange={(e) => setDraft({ ...draft, key: e.target.value })}
              />
            </label>
            <label className="pr-field">
              <span>名称</span>
              <input className="pr-input" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            </label>
            <label className="pr-field">
              <span>
                性质
                <InfoDot tip={`规则策略据此分类。当前：${kindHint}`} label="性质说明" />
              </span>
              <select className="pr-input" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
                {KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="pr-field">
            <span>
              一句话说明
              <InfoDot tip="给模型决策看的一句话（也是列表里的悬浮说明）" label="一句话说明" />
            </span>
            <input
              className="pr-input"
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          <label className="pr-field">
            <span>
              本轮指令
              <InfoDot tip="directive：选中该节点时进本轮提示词的第一段指令" label="本轮指令说明" />
            </span>
            <textarea
              className="pr-input pr-area"
              rows={3}
              value={draft.directive}
              onChange={(e) => setDraft({ ...draft, directive: e.target.value })}
            />
          </label>
          <label className="pr-field">
            <span>
              附加提示词
              <InfoDot tip="可省；追加在指令后面" label="附加提示词说明" />
            </span>
            <textarea
              className="pr-input pr-area"
              rows={3}
              value={draft.prompt}
              onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
            />
          </label>
          <label className="pr-field">
            <span>
              本轮禁止项
              <InfoDot tip="一行一条；选中该节点时进提示词的「本轮禁止」列表" label="本轮禁止项说明" />
            </span>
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

      {loading ? (
        <div className="pr-empty">加载中…</div>
      ) : nodes.length === 0 ? (
        <div className="pr-empty">还没有节点——新增一个，或把出厂默认写进本仓库（切换任意默认行的启用即可）。</div>
      ) : (
        <table className={`pr-table pr-node-table${compact ? ' pr-table-compact' : ''}`}>
          <thead>
            <tr>
              <th>key</th>
              <th>名称</th>
              <th>性质</th>
              <th className="pr-col-toggle">启用</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {nodes.map((n) => (
              <tr key={`${n.repoKey}:${n.id}:${n.key}`} className={n.enabled ? '' : 'is-off'}>
                <td className="pr-code">{n.key}</td>
                <td>
                  <span className="pr-node-name">{n.label}</span>
                  {n.description ? <InfoDot tip={n.description} label={`${n.label} 说明`} /> : null}
                </td>
                <td>{KINDS.find((k) => k.id === (n.kind || 'auto'))?.label || n.kind}</td>
                <td className="pr-col-toggle">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={n.enabled}
                    className={`pr-switch${n.enabled ? ' is-on' : ''}`}
                    title={n.enabled ? '已启用：规则策略会从它里面挑' : '已停用：不参与本轮路由'}
                    disabled={busy}
                    onClick={() => void toggle(n)}
                  >
                    <span className="pr-switch-dot" />
                  </button>
                </td>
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
    </div>
  );
}
