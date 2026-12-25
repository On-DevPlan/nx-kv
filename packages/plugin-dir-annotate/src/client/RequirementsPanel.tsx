// 任务编辑页底部「目录要求」面板。
//
// 数据分两层：条目（目录 / 文件 + 标题 + 要求正文）按仓库保存；本主题启用哪些
// 条目按 topicKey 保存（默认不启用）。领取时插件自己把启用条目渲染成提示词，
// 全局模板只取 {{prompt}}。目录 / 文件不靠手输：表单里复用插件的
// `/api/plugins/tree` 浏览仓库，列表与树都带筛选。
//
// 交互口径（#224）：没有「管理模式」，每条条目自带「启用 / 停用 · 编辑 · 删除」；
// 正在编辑的那条在列表里始终可见（筛选也保留）并高亮「编辑中」；删除走行内二次确认。
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  PluginClientApi,
  PluginContextView,
} from '@nx-kv/plugin-sdk/client';
import PathPicker from './PathPicker.js';
import PathSuggest from './PathSuggest.js';

interface Requirement {
  id: string;
  repoKey: string;
  dir: string;
  title: string;
  detail: string;
  position: number;
}

interface RequirementList {
  repoKey: string;
  repoName?: string;
  entries?: Requirement[];
}

interface FormState {
  id: string;
  dir: string;
  title: string;
  detail: string;
}

const EMPTY_FORM: FormState = { id: '', dir: '', title: '', detail: '' };

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

function repoNameOf(context: PluginContextView | null, repoKey: string): string {
  if (!context || !repoKey) return repoKey;
  const hit = context.repos.find((r) => r.key === repoKey) || (context.repo?.key === repoKey ? context.repo : null);
  if (hit) return hit.name;
  if (context.topic.repoKey === repoKey && context.topic.repoName) return context.topic.repoName;
  return repoKey;
}

/** 组主题可以切仓库：路径创建要落到「当前选中仓库」的根，而不是主题的根。 */
function repoRootOf(context: PluginContextView | null, repoKey: string): string {
  if (!context || !repoKey) return '';
  const hit = context.repos.find((r) => r.key === repoKey) || (context.repo?.key === repoKey ? context.repo : null);
  if (hit) return hit.path;
  if (context.topic.repoKey === repoKey) return context.topic.repoRoot || '';
  return '';
}

export default function RequirementsPanel({ api }: { api: PluginClientApi }) {
  const topicKey = String(api.ctx.topicKey || api.ctx.topic?.key || api.ctx.location?.dirKey || '');
  const initialRepo = String(api.ctx.repoKey || api.ctx.topic?.repoKey || '');
  // 宿主的任务行每次刷新都是新对象 → api 也会重建；这里始终取最新的 api。
  const apiRef = useRef(api);
  apiRef.current = api;

  const [context, setContext] = useState<PluginContextView | null>(null);
  const [repoKey, setRepoKey] = useState(initialRepo);
  const [repoName, setRepoName] = useState(initialRepo);
  const [repoRoot, setRepoRoot] = useState('');
  const [entries, setEntries] = useState<Requirement[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  /** 行内删除二次确认：记录正在确认删除的条目 id（空 = 没有待确认）。 */
  const [confirmId, setConfirmId] = useState('');

  const editingId = formOpen ? form.id : '';

  const shownEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = needle
      ? entries.filter((e) => [e.title, e.dir, e.detail].join(' ').toLowerCase().includes(needle))
      : entries;
    // 正在编辑的那条永远排在最前（紧贴表单）：筛选把它藏了会让人以为改丢了。
    if (!editingId) return rows;
    const target = entries.find((e) => e.id === editingId);
    if (!target) return rows;
    return [target, ...rows.filter((r) => r.id !== editingId)];
  }, [entries, query, editingId]);

  const resetPicker = () => {
    setPickerOpen(false);
  };

  const loadRepo = async (repo: string, name: string, root = '') => {
    const [list, picked] = await Promise.all([
      apiRef.current.rpc('requirementsList', { repoKey: repo }) as Promise<RequirementList>,
      apiRef.current.rpc('topicRequirementsGet', { topicKey }) as Promise<{ ids?: string[] }>,
    ]);
    const rows = Array.isArray(list?.entries) ? list.entries : [];
    const ids = new Set(
      (Array.isArray(picked?.ids) ? picked.ids : []).filter((id) => rows.some((row) => row.id === id)),
    );
    setRepoKey(repo);
    setRepoName(name || String(list?.repoName || '') || repo);
    setRepoRoot(root);
    setEntries(rows);
    setSelected(ids);
    setQuery('');
    setFormOpen(false);
    setForm(EMPTY_FORM);
    setConfirmId('');
    resetPicker();
  };

  const init = async () => {
    setLoading(true);
    setError('');
    try {
      const [c, settings] = await Promise.all([
        apiRef.current.host.get<PluginContextView>('/api/plugins/context', {
          topicKey,
          groupKey: apiRef.current.ctx.groupKey || '',
          repoKey: initialRepo,
          cwd: apiRef.current.ctx.cwd || '',
        }),
        apiRef.current.rpc('getSettings').catch(() => null) as Promise<{ showHidden?: boolean } | null>,
      ]);
      setContext(c);
      setShowHidden(!!settings?.showHidden);
      let next = initialRepo || c.topic.repoKey || c.repo?.key || '';
      if (!next && c.topic.kind === 'group' && c.repos.length === 1) next = c.repos[0]?.key || '';
      if (!next) {
        setRepoKey('');
        setRepoName('');
        setEntries([]);
        setSelected(new Set());
        return;
      }
      await loadRepo(next, repoNameOf(c, next), repoRootOf(c, next));
    } catch (e) {
      setError(msgOf(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void init();
    // 只在主题 / 归属仓库变化时重新初始化（组任务切换真实 repo 会同时变）。
    // api 的 identity 会随任务行刷新变化，不能进依赖——否则每次轮询都会重置表单。
  }, [topicKey, initialRepo]);

  const switchRepo = async (repo: string) => {
    if (!repo) return;
    setBusy(true);
    setError('');
    try {
      await loadRepo(repo, repoNameOf(context, repo), repoRootOf(context, repo));
    } catch (e) {
      setError(msgOf(e));
    } finally {
      setBusy(false);
    }
  };

  const togglePicker = () => {
    setPickerOpen((cur) => !cur);
  };

  const pickPath = (path: string, fallbackTitle = '') => {
    const value = path || '.';
    setForm((cur) => ({
      ...cur,
      dir: value,
      title: cur.title.trim() ? cur.title : fallbackTitle,
    }));
    resetPicker();
  };

  // 单个条目的启用 / 停用：点击即写本主题的启用列表，不做多选 + 批量保存。
  const toggleEnable = async (id: string) => {
    if (!topicKey) {
      api.toast('当前任务没有主题定位，无法保存');
      return;
    }
    if (busy) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setBusy(true);
    setBusyId(id);
    try {
      const r = (await api.rpc('topicRequirementsSave', {
        topicKey,
        ids: [...next],
      })) as { ids?: string[] };
      setSelected(new Set(Array.isArray(r?.ids) ? r.ids : [...next]));
    } catch (e) {
      api.toast(msgOf(e));
    } finally {
      setBusy(false);
      setBusyId('');
    }
  };

  const startAdd = () => {
    setForm(EMPTY_FORM);
    setFormOpen(true);
    setConfirmId('');
    resetPicker();
  };

  const startEdit = (entry: Requirement) => {
    setForm({ id: entry.id, dir: entry.dir, title: entry.title, detail: entry.detail });
    setFormOpen(true);
    setConfirmId('');
    resetPicker();
  };

  const closeForm = () => {
    setFormOpen(false);
    setForm(EMPTY_FORM);
    resetPicker();
  };

  const saveEntry = async () => {
    if (!repoKey) return;
    if (busy) return;
    const dir = form.dir.trim();
    const title = form.title.trim();
    const detail = form.detail.trim();
    if (!dir || !title || !detail) {
      api.toast('路径、标题、要求正文都要填');
      return;
    }
    setBusy(true);
    try {
      const r = (await api.rpc('requirementsSave', {
        repoKey,
        id: form.id || undefined,
        dir,
        title,
        detail,
      })) as { entries?: Requirement[] };
      setEntries(Array.isArray(r?.entries) ? r.entries : []);
      api.toast(form.id ? '目录要求已更新' : '目录要求已添加');
      closeForm();
    } catch (e) {
      api.toast(msgOf(e));
    } finally {
      setBusy(false);
    }
  };

  const removeEntry = async (id: string) => {
    if (!repoKey || busy) return;
    setBusy(true);
    try {
      const r = (await api.rpc('requirementsRemove', { repoKey, id })) as { entries?: Requirement[] };
      const nextEntries = Array.isArray(r?.entries) ? r.entries : [];
      setEntries(nextEntries);
      setConfirmId('');
      // 删掉的正是正在编辑的那条 → 表单一并收掉，别留一张改空了的表单。
      if (editingId === id) closeForm();
      setSelected((cur) => {
        const next = new Set(cur);
        next.delete(id);
        return next;
      });
      api.toast('目录要求已删除');
    } catch (e) {
      api.toast(msgOf(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="daq-empty">读取目录要求…</div>;
  if (error) {
    return (
      <div className="daq-empty">
        读取失败：{error}
        <button type="button" className="btn ghost sm" onClick={() => void init()}>
          重试
        </button>
      </div>
    );
  }

  // 表单放列表上方：面板高度有限时，放在列表后面会被挤出可视区，点了「新增」像没反应。
  const formView = formOpen ? (
    <form
      className="daq-form"
      onSubmit={(e) => {
        e.preventDefault();
        void saveEntry();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) {
          e.preventDefault();
          closeForm();
        }
      }}
    >
      <div className="daq-form-head">
        <b className="daq-form-title">{form.id ? '编辑目录要求' : '新增目录要求'}</b>
        <span className="daq-form-target">
          {form.id ? `正在编辑：${form.title || '（未命名条目）'}` : '路径 / 标题 / 要求正文都填完即可添加'}
        </span>
      </div>

      <div className="daq-form-row">
        <PathSuggest
          api={api}
          repoKey={repoKey}
          repoRoot={repoRoot}
          showHidden={showHidden}
          value={form.dir}
          disabled={busy}
          hidden={pickerOpen}
          autoFocus={!form.id}
          onChange={(next) => setForm((cur) => ({ ...cur, dir: next }))}
          onPick={pickPath}
          onBrowse={togglePicker}
        />
        <button type="button" className="btn ghost sm" disabled={busy} onClick={togglePicker}>
          {pickerOpen ? '收起浏览' : '完整浏览…'}
        </button>
      </div>
      <input
        className="daq-input"
        value={form.title}
        maxLength={80}
        placeholder="标题（如：docs 文档必须随代码更新）"
        onChange={(e) => setForm((cur) => ({ ...cur, title: e.target.value }))}
      />
      <textarea
        className="daq-textarea"
        rows={3}
        value={form.detail}
        maxLength={4000}
        placeholder="要求正文：完成本任务后要检查 / 更新什么，交付前达到什么状态…"
        onChange={(e) => setForm((cur) => ({ ...cur, detail: e.target.value }))}
      />

      {pickerOpen ? (
        <PathPicker
          api={api}
          repoKey={repoKey}
          repoName={repoName}
          showHidden={showHidden}
          onToggleHidden={setShowHidden}
          onPick={pickPath}
          onClose={resetPicker}
        />
      ) : null}

      <div className="daq-form-acts">
        <span className="daq-form-note">Esc 取消</span>
        <span className="daq-spacer" />
        <button type="button" className="btn ghost sm" onClick={closeForm} disabled={busy}>
          取消
        </button>
        <button type="submit" className="btn ghost sm daq-cta" disabled={busy}>
          {busy ? '保存中…' : form.id ? '保存修改' : '添加条目'}
        </button>
      </div>
    </form>
  ) : null;

  return (
    <div className="daq-panel">
      {/* 头 / 提示 / 表单 / 筛选 / 列表都在滚动层里；主操作在滚动层之外的底栏，
          dock 被拖矮时「新增条目」也不会被滚走。 */}
      <div className="daq-scroll">
        <div className="daq-head">
          <b>目录要求{repoName ? ` · ${repoName}` : ''}</b>
          <span className="daq-count">
            本主题启用 {selected.size} 条
            {entries.length > 0 ? ` · 仓库共 ${entries.length} 条` : ''}
          </span>
          <span className="daq-spacer" />
          <button
            type="button"
            className="btn ghost sm"
            disabled={busy || formOpen}
            onClick={() => void init()}
          >
            刷新
          </button>
        </div>

        <div className="daq-hint">
          条目按仓库保存；「启用」只记在当前主题下，同一主题的任务共享。
        </div>

        {!repoKey ? (
          context?.topic.kind === 'group' && context.repos.length > 0 ? (
            <div className="daq-pick">
              <span>选择仓库：</span>
              <select value="" disabled={busy} onChange={(e) => void switchRepo(e.target.value)}>
                <option value="">请选择</option>
                {context.repos.map((repo) => (
                  <option key={repo.key} value={repo.key}>
                    {repo.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="daq-empty">当前主题没有关联仓库，先在仓库页或组页选定仓库。</div>
          )
        ) : (
          <>
            {formView}

            {entries.length > 0 ? (
              <div className="daq-filter">
                <input
                  className="daq-input"
                  value={query}
                  placeholder="筛选条目：标题 / 路径 / 要求…"
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query ? (
                  <button type="button" className="btn ghost xs" onClick={() => setQuery('')}>
                    清除
                  </button>
                ) : null}
                {editingId ? <span className="daq-filter-note">筛选只影响列表显示，正在编辑的条目始终保留</span> : null}
              </div>
            ) : null}

            <div className={`daq-list${entries.length === 0 ? ' is-empty' : ''}`}>
              {entries.length === 0 ? (
                <div className="daq-empty">
                  这个仓库还没有目录要求条目。例如「docs 目录的文档必须随代码更新」。用右下角「新增条目」加第一条。
                </div>
              ) : shownEntries.length === 0 ? (
                <div className="daq-empty">没有匹配「{query}」的条目。</div>
              ) : (
                shownEntries.map((entry) => {
                  const enabled = selected.has(entry.id);
                  const isEditing = editingId === entry.id;
                  return (
                    <div
                      className={'daq-row' + (enabled ? ' on' : '') + (isEditing ? ' editing' : '')}
                      key={entry.id}
                    >
                      <div className="daq-main">
                        <div className="daq-row-head">
                          <span className="daq-title">{entry.title}</span>
                          <span className={`daq-state${enabled ? ' on' : ''}`}>
                            {enabled ? '已启用' : '未启用'}
                          </span>
                          {isEditing ? <span className="daq-state editing">编辑中</span> : null}
                        </div>
                        <span className="daq-dir">{entry.dir}</span>
                        <span className="daq-detail">{entry.detail}</span>
                      </div>
                      <div className="daq-side">
                        {confirmId === entry.id ? (
                          <div className="daq-confirm">
                            <span className="daq-confirm-text">删除这条？</span>
                            <button
                              type="button"
                              className="btn ghost xs danger"
                              disabled={busy}
                              onClick={() => void removeEntry(entry.id)}
                            >
                              {busy ? '删除中…' : '确认删除'}
                            </button>
                            <button
                              type="button"
                              className="btn ghost xs"
                              disabled={busy}
                              onClick={() => setConfirmId('')}
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <div className="daq-row-acts">
                            <button
                              type="button"
                              className={`btn ghost xs${enabled ? '' : ' daq-cta'}`}
                              disabled={busy || !topicKey}
                              onClick={() => void toggleEnable(entry.id)}
                            >
                              {busyId === entry.id ? '保存中…' : enabled ? '停用' : '启用'}
                            </button>
                            <button
                              type="button"
                              className="btn ghost xs"
                              disabled={busy}
                              onClick={() => startEdit(entry)}
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              className="btn ghost xs danger daq-del"
                              disabled={busy}
                              onClick={() => setConfirmId(entry.id)}
                            >
                              删除
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>

      {/* 底栏：唯一主操作，固定在滚动层之外（#220 的口径：同一动作只摆一个 CTA） */}
      {repoKey ? (
        <div className="daq-foot">
          <span className="daq-hint">新增 / 编辑 / 删除影响该仓库的所有主题。</span>
          <span className="daq-spacer" />
          <button
            type="button"
            className="btn ghost sm daq-cta"
            disabled={busy || formOpen}
            onClick={startAdd}
          >
            + 新增条目
          </button>
        </div>
      ) : null}
    </div>
  );
}
