// 任务编辑页底部 dock 的「任务模板」面板：给当前任务绑定多条模板，并按作用域编辑提示词。
//
// 绑定按 task.id 存插件自己的表（taskTemplatesGet / taskTemplatesSave）；
// 可用模板由 taskTemplatesList 按当前上下文过滤（全局 + 当前仓库 / 主题 / 组）。
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';

interface TemplateView {
  id: string;
  name: string;
  body: string;
  builtin: boolean;
  scope: string[];
  slots: { key: string; label: string }[];
}

interface EditorState {
  id: string;
  name: string;
  body: string;
  /** '*' 或 repo:<key> / topic:<key> / group:<key>。 */
  scope: string;
}

const NEW_BODY = `## 补充要求


## 验收
- [ ] …`;

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

function localOf(entryId: string): string {
  const text = String(entryId || '');
  return text.startsWith('task-template:') ? text.slice('task-template:'.length) : text;
}

function summaryOf(body: string): string {
  const line = String(body || '')
    .split('\n')
    .map((s) => s.trim().replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, ''))
    .find(Boolean);
  return (line || '（空模板）').slice(0, 80);
}

function scopeText(scope: readonly string[]): string {
  if (scope.includes('*')) return '全局';
  return scope
    .map((item) => {
      if (item.startsWith('repo:')) return `仓库 ${item.slice('repo:'.length)}`;
      if (item.startsWith('topic:')) return `主题 ${item.slice('topic:'.length)}`;
      if (item.startsWith('group:')) return `组 ${item.slice('group:'.length)}`;
      return item;
    })
    .join(' / ');
}

export default function TaskTemplatesPanel({ api }: { api: PluginClientApi }) {
  const taskKey = String(api.ctx.location?.taskId || '');
  const repoKey = String(api.ctx.repoKey || '');
  const topicKey = String(api.ctx.topicKey || '');
  const groupKey = String(api.ctx.groupKey || '');
  const apiRef = useRef(api);
  apiRef.current = api;

  const [templates, setTemplates] = useState<TemplateView[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<EditorState | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [list, picked] = await Promise.all([
        apiRef.current.rpc<{ templates?: TemplateView[] }>('taskTemplatesList'),
        apiRef.current.rpc<{ ids?: string[] }>('taskTemplatesGet', { taskKey }),
      ]);
      setTemplates(Array.isArray(list?.templates) ? list.templates : []);
      setSelected(new Set((Array.isArray(picked?.ids) ? picked.ids : []).map(localOf)));
    } catch (e) {
      setError(msgOf(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!taskKey) {
      setLoading(false);
      return;
    }
    void load();
    // api 会随任务行刷新重建，不能进依赖；任务 / 仓库变化才重新取数。
  }, [taskKey, repoKey, topicKey, groupKey]);

  const localIds = useMemo(() => new Set(templates.map((t) => localOf(t.id))), [templates]);
  const missing = useMemo(() => [...selected].filter((id) => !localIds.has(id)), [selected, localIds]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return templates;
    return templates.filter((t) =>
      [t.name, t.body, scopeText(t.scope)].join(' ').toLowerCase().includes(needle),
    );
  }, [templates, query]);

  const toggleBind = async (localId: string) => {
    if (!taskKey) {
      api.toast('任务号未确定，无法保存');
      return;
    }
    if (busy) return;
    const next = new Set(selected);
    if (next.has(localId)) next.delete(localId);
    else next.add(localId);
    setBusy(true);
    setBusyId(localId);
    try {
      const r = await api.rpc<{ ids?: string[] }>('taskTemplatesSave', { taskKey, ids: [...next] });
      setSelected(new Set((Array.isArray(r?.ids) ? r.ids : [...next]).map(localOf)));
    } catch (e) {
      api.toast(msgOf(e));
    } finally {
      setBusy(false);
      setBusyId('');
    }
  };

  const scopeOptions = useMemo(() => {
    const out: { value: string; label: string }[] = [{ value: '*', label: '全局（所有仓库）' }];
    if (repoKey) out.push({ value: `repo:${repoKey}`, label: `当前仓库（${repoKey}）` });
    if (topicKey) out.push({ value: `topic:${topicKey}`, label: '当前主题' });
    if (groupKey) out.push({ value: `group:${groupKey}`, label: '当前组' });
    return out;
  }, [repoKey, topicKey, groupKey]);

  const startNew = () => {
    setEditing({ id: '', name: '', body: NEW_BODY, scope: repoKey ? `repo:${repoKey}` : '*' });
  };

  const startEdit = (tpl: TemplateView) => {
    if (tpl.builtin) return;
    const scope = tpl.scope.includes('*')
      ? '*'
      : tpl.scope.find((item) => scopeOptions.some((opt) => opt.value === item)) || tpl.scope[0] || '*';
    setEditing({ id: tpl.id, name: tpl.name, body: tpl.body, scope });
  };

  const save = async () => {
    if (!editing || busy) return;
    if (!editing.name.trim()) {
      api.toast('模板名不能为空');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        name: editing.name.trim(),
        body: editing.body,
        scope: [editing.scope],
      };
      if (editing.id) await api.rpc('updateTemplate', { id: editing.id, ...payload });
      else await api.rpc('addTemplate', payload);
      setEditing(null);
      await load();
      api.toast(editing.id ? '模板已保存' : '模板已创建');
    } catch (e) {
      api.toast(msgOf(e));
    } finally {
      setBusy(false);
    }
  };

  if (!taskKey) return <div className="tpl-dock-empty">任务号未确定。</div>;
  if (loading) return <div className="tpl-dock-empty">读取任务模板…</div>;
  if (error) {
    return (
      <div className="tpl-dock-empty">
        读取失败：{error}
        <button type="button" className="btn ghost sm" onClick={() => void load()}>
          重试
        </button>
      </div>
    );
  }

  return (
    <div className="tpl-dock">
      <div className="tpl-dock-head">
        <b>{`任务模板 #${taskKey}`}</b>
        <span className="tpl-dock-count">已绑定 {selected.size}</span>
        <span className="tpl-dock-spacer" />
        <input
          className="tpl-dock-search"
          value={query}
          placeholder="搜索模板名 / 正文"
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void load()}>
          刷新
        </button>
        <button type="button" className="btn ghost sm tpl-dock-cta" disabled={busy || !!editing} onClick={startNew}>
          + 新建模板
        </button>
      </div>

      {editing ? (
        <div className="tpl-dock-editor">
          <div className="tpl-dock-editor-head">
            <b>{editing.id ? '编辑模板' : '新建模板'}</b>
            <span className="tpl-dock-hint">作用域决定哪些仓库 / 任务能看到这条模板</span>
          </div>
          <input
            className="tpl-dock-input"
            value={editing.name}
            maxLength={60}
            placeholder="模板名（如：交付前自查清单）"
            onChange={(e) => setEditing((cur) => (cur ? { ...cur, name: e.target.value } : cur))}
          />
          <select
            className="tpl-dock-select"
            value={editing.scope}
            onChange={(e) => setEditing((cur) => (cur ? { ...cur, scope: e.target.value } : cur))}
          >
            {scopeOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
            {!scopeOptions.some((opt) => opt.value === editing.scope) ? (
              <option value={editing.scope}>保持原作用域（{editing.scope}）</option>
            ) : null}
          </select>
          <textarea
            className="tpl-dock-textarea"
            value={editing.body}
            rows={6}
            placeholder="补充提示词 / 要求正文…"
            onChange={(e) => setEditing((cur) => (cur ? { ...cur, body: e.target.value } : cur))}
          />
          <div className="tpl-dock-editor-acts">
            <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setEditing(null)}>
              取消
            </button>
            <button type="button" className="btn ghost sm tpl-dock-cta" disabled={busy} onClick={() => void save()}>
              {busy ? '保存中…' : editing.id ? '保存修改' : '创建模板'}
            </button>
          </div>
        </div>
      ) : null}

      {missing.length > 0 ? (
        <div className="tpl-dock-warn">
          有 {missing.length} 条已绑定模板在当前上下文不可见（来源仓库不同或已删除）；仍会保留，可点「移除」清掉。
        </div>
      ) : null}

      <div className="tpl-dock-list">
        {filtered.length === 0 ? (
          <div className="tpl-dock-empty">
            {templates.length === 0
              ? '当前仓库还没有可用模板；点「+ 新建模板」在本仓库或全局创建一条。'
              : `没有匹配「${query}」的模板。`}
          </div>
        ) : (
          filtered.map((tpl) => {
            const localId = localOf(tpl.id);
            const picked = selected.has(localId);
            return (
              <div className={'tpl-dock-row' + (picked ? ' is-on' : '')} key={tpl.id}>
                <div className="tpl-dock-main">
                  <div className="tpl-dock-line">
                    <b className="tpl-dock-name">{tpl.name}</b>
                    <span className={'tpl-dock-scope' + (tpl.scope.includes('*') ? ' is-global' : '')}>
                      {scopeText(tpl.scope)}
                    </span>
                    {tpl.builtin ? <span className="tpl-dock-badge">内置</span> : null}
                  </div>
                  <span className="tpl-dock-sum">{summaryOf(tpl.body)}</span>
                </div>
                <div className="tpl-dock-side">
                  <span className={`tpl-dock-state${picked ? ' on' : ''}`}>{picked ? '已绑定' : '未绑定'}</span>
                  <button
                    type="button"
                    className={`btn ${picked ? 'ghost' : 'primary'} xs`}
                    disabled={busy}
                    onClick={() => void toggleBind(localId)}
                  >
                    {busyId === localId ? '保存中…' : picked ? '移除' : '绑定'}
                  </button>
                  <button
                    type="button"
                    className="btn ghost xs"
                    disabled={busy || tpl.builtin}
                    onClick={() => startEdit(tpl)}
                  >
                    编辑
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
