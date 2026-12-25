// 插件自管理页（左下角「任务模板」条目）：模板列表 + 新建/编辑/拖拽排序/删除。
// 「新建页默认入口」由宿主按主题配置（新建任务下拉里的「配置新建页行为…」），插件不再持有默认项。
import { useEffect, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';

interface TemplateView {
  id: string;
  name: string;
  body: string;
  builtin: boolean;
  scope: string[];
  vars: Record<string, string>;
  sortOrder: number;
  slots: { key: string; label: string }[];
}

interface TemplateData {
  templates: TemplateView[];
}

const NEW_BODY = `## 背景


## 验收
- [ ] …

## 约束
- …`;

/** 拖拽落点：before = 插到该行之前，after = 之后。 */
type DropPos = 'before' | 'after';

export default function ManagePage({ api }: { api: PluginClientApi }) {
  const [data, setData] = useState<TemplateData | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState('');
  const [dragId, setDragId] = useState('');
  const [drop, setDrop] = useState<{ id: string; pos: DropPos } | null>(null);

  const apply = (result: any) => {
    if (result && Array.isArray(result.templates)) setData({ templates: result.templates });
  };

  const load = async () => {
    setBusy(true);
    try {
      setData(await api.rpc('listTemplates'));
    } catch (e) {
      api.toast(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  // 删除确认：Esc 或点行外取消
  useEffect(() => {
    if (!confirmId) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfirmId(''); };
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el?.closest(`[data-row-id="${confirmId}"]`)) setConfirmId('');
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [confirmId]);

  const startNew = () => setEditing({ id: '', name: '', body: NEW_BODY });
  const startEdit = (t: TemplateView) => setEditing({ id: t.id, name: t.name, body: t.body });
  const cancelEdit = () => setEditing(null);

  const save = async () => {
    if (!editing || busy) return;
    if (!editing.name.trim()) {
      api.toast('模板名不能为空');
      return;
    }
    setBusy(true);
    try {
      const result = editing.id
        ? await api.rpc('updateTemplate', { id: editing.id, name: editing.name.trim(), body: editing.body })
        : await api.rpc('addTemplate', { name: editing.name.trim(), body: editing.body });
      apply(result);
      setEditing(null);
      api.toast(editing.id ? '模板已保存' : '模板已创建');
    } catch (e) {
      api.toast(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (t: TemplateView) => {
    if (busy) return;
    setBusy(true);
    try {
      apply(await api.rpc('removeTemplate', { id: t.id }));
      setConfirmId('');
      api.toast(`已删除「${t.name}」`);
    } catch (e) {
      api.toast(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  /** 把拖拽行插到目标行的前/后；内置模板固定第一，不能拖也不能被越过。 */
  const commitDrop = async (target: TemplateView, pos: DropPos) => {
    const moving = templates.find((t) => t.id === dragId);
    setDrop(null);
    setDragId('');
    if (!data || !moving || busy || moving.builtin || target.id === moving.id) return;
    const rest = templates.filter((t) => t.id !== moving.id);
    let at = rest.findIndex((t) => t.id === target.id);
    if (at < 0) return;
    if (pos === 'after') at += 1;
    if (at < 1) at = 1; // 内置行永远在最前
    const next = [...rest.slice(0, at), moving, ...rest.slice(at)].map((t) => t.id);
    setBusy(true);
    try {
      apply(await api.rpc('reorder', { ids: next }));
    } catch (e) {
      api.toast(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  const templates = data?.templates || [];
  const custom = templates.filter((t) => !t.builtin).length;

  const icon = (name: string, fallback: string) => api.renderIcon?.(name, 16) ?? fallback;

  return (
    <div className="rp-page tpl-page">
      <div className="page-head">
        <div className="title-block">
          <h2><span className="plug-h2-ico">{api.renderIcon?.('template', 18)}</span>任务模板</h2>
          <p className="muted tpl-head-note">
            新建任务时的正文骨架；带 {'{{槽位}}'} 的模板会先进入参数填写页。
            <br />
            拖拽左侧手柄调整顺序；默认打开哪一项，由新建任务下拉的「配置新建页行为…」决定。
          </p>
        </div>
        <div className="acts">
          <button type="button" className="btn primary sm" disabled={busy} onClick={startNew}>
            新建模板
          </button>
        </div>
      </div>

      {editing ? (
        <div className="tpl-editor">
          <input
            className="tpl-name-input"
            value={editing.name}
            placeholder="模板名（如：缺陷修复 / 调研任务）"
            onChange={(e) => setEditing((cur) => (cur ? { ...cur, name: e.target.value } : cur))}
          />
          <textarea
            className="tpl-fill-input tpl-body-input"
            value={editing.body}
            onChange={(e) => setEditing((cur) => (cur ? { ...cur, body: e.target.value } : cur))}
          />
          <div className="tpl-editor-foot">
            <button type="button" className="btn ghost sm" disabled={busy} onClick={cancelEdit}>取消</button>
            <button type="button" className="btn primary sm" disabled={busy} onClick={() => void save()}>
              {editing.id ? '保存' : '创建'}
            </button>
          </div>
        </div>
      ) : null}

      {busy && !templates.length ? <div className="muted" style={{ padding: 8 }}>读取模板…</div> : null}

      <div className="tpl-mng-list">
        {templates.map((t) => {
          const dropping = drop?.id === t.id;
          const cls = [
            'tpl-mng-row',
            t.builtin ? 'is-builtin' : '',
            dragId === t.id ? 'is-dragging' : '',
            dropping ? `is-drop-${drop?.pos}` : '',
          ].filter(Boolean).join(' ');
          return (
            <div
              className={cls}
              key={t.id}
              data-row-id={t.id}
              draggable={!t.builtin}
              onDragStart={(e) => {
                if (t.builtin) return;
                setDragId(t.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', t.id);
              }}
              onDragOver={(e) => {
                if (!dragId || t.builtin) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
                const pos: DropPos = e.clientY < box.top + box.height / 2 ? 'before' : 'after';
                setDrop({ id: t.id, pos });
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                if (drop?.id === t.id) setDrop(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                void commitDrop(t, drop?.pos ?? 'before');
              }}
              onDragEnd={() => {
                setDragId('');
                setDrop(null);
              }}
            >
              <span
                className="tpl-mng-grip"
                title={t.builtin ? '内置模板固定在最前' : '拖拽调整顺序'}
                aria-hidden
              >
                {t.builtin ? icon('lock', '·') : icon('grip', '⋮⋮')}
              </span>
              <div className="tpl-mng-main">
                <div className="tpl-mng-line">
                  <span className="tpl-mng-name" title={t.name}>{t.name}</span>
                </div>
                <div className="tpl-card-sum">{summaryOf(t.body, t.name) || '（空模板）'}</div>
              </div>
              <div className="tpl-mng-meta">
                {t.builtin ? <span className="tpl-badge">内置 · 固定第一</span> : null}
                <span className="tpl-badge soft">{scopeText(t.scope)}</span>
                {t.slots.length ? <span className="tpl-badge soft">{t.slots.length} 个槽位</span> : null}
              </div>
              <div className="tpl-mng-acts" onClick={(e) => e.stopPropagation()}>
                {!t.builtin ? (
                  confirmId === t.id ? (
                    <span className="tpl-confirm">
                      <span className="tpl-confirm-q">删除？</span>
                      <button
                        type="button"
                        className="tpl-text-btn is-danger"
                        disabled={busy}
                        onClick={() => void remove(t)}
                      >
                        删除
                      </button>
                      <button
                        type="button"
                        className="tpl-text-btn"
                        disabled={busy}
                        onClick={() => setConfirmId('')}
                      >
                        取消
                      </button>
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="tpl-icon-btn"
                        title="编辑模板"
                        aria-label="编辑模板"
                        disabled={busy}
                        onClick={() => startEdit(t)}
                      >
                        {icon('edit', '✎')}
                      </button>
                      <button
                        type="button"
                        className="tpl-icon-btn"
                        title="删除模板"
                        aria-label="删除模板"
                        disabled={busy}
                        onClick={() => setConfirmId(t.id)}
                      >
                        {icon('trash', '×')}
                      </button>
                    </>
                  )
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {data && !custom ? (
        <div className="tpl-empty">
          <span>还没有自定义模板，模板会出现在新建任务的下拉里。</span>
          <button type="button" className="btn ghost sm" disabled={busy} onClick={startNew}>新建模板</button>
        </div>
      ) : null}
    </div>
  );
}

function summaryOf(body: string, name = ''): string {
  const lines = String(body || '')
    .split('\n')
    .map((line) => line.trim().replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, ''))
    .filter((line) => line && !/^([-*_=]\s*){3,}$/.test(line) && line !== name);
  return lines.slice(0, 2).join(' · ');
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