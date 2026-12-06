// 段模板管理（#161/#244）：出厂 builtin + 用户条目的多模板管理。
// 交互收敛成一套：模板列表即选择器，点行 = 切换并启用；列表最后一行永远是「创建新模板」，
// 行尾提供重命名 / 删除。文本编辑只针对当前选中的用户模板，builtin 只读。
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Button } from '../../components/button/index.jsx';
import { useToast } from '../../components/toast/index.jsx';
import { useSaveScope } from '../../modules/use-save-scope.js';
import {
  activatePromptTemplate,
  deletePromptTemplate,
  savePromptTemplate,
} from './api.js';
import './prompt-template.css';

/** 某段的用户层模板数据（/api/prompt/registry 的 segmentTemplates[id]）。 */
export interface SegmentTemplates {
  activeId: string;
  items: { id: string; name: string; text: string; createdAt?: number }[];
}

interface EditorProps {
  segment: string;
  label: string;
  /** 出厂正文（插件类 templates[0]，不可改） */
  builtinText: string;
  /** 用户层数据（无记录 = 启用 builtin、无条目） */
  seg: SegmentTemplates | undefined;
  /** 任何落盘成功后回调（主组件刷新注册表，不弹提示） */
  onChanged: () => void;
}

export default function PromptTemplateEditor({ segment, label, builtinText, seg, onChanged }: EditorProps) {
  const toast = useToast();
  const activeId = seg?.activeId || 'builtin';
  const items = seg?.items || [];

  // editId：列表里正在看的那条（点行即启用，所以通常等于 activeId）
  const [editId, setEditId] = useState<string>(activeId);
  const [editText, setEditText] = useState<string>(builtinText);
  const [busy, setBusy] = useState(false);
  // 行内重命名：renamingId 命中时该行名字变成输入框
  const [renamingId, setRenamingId] = useState<string>('');
  const [renameVal, setRenameVal] = useState<string>('');

  useEffect(() => {
    setEditId(activeId);
  }, [segment, activeId]);

  // 选中的模板变化 / 库里的正文被外部刷新 → 同步正文。
  // 只有「切换了模板」或「当前正文还停在上次同步值」（用户没改过）才覆盖；
  // 用户正在输入时，注册表刷新（保存/改名/删除/重载）不许冲掉草稿。
  const syncedRef = useRef('');
  const lastSyncedRef = useRef<string | null>(null);
  useEffect(() => {
    const key = `${segment}\u0000${editId}`;
    const stored = editId === 'builtin'
      ? builtinText
      : (seg?.items || []).find((t) => t.id === editId)?.text;
    if (stored == null) return;
    const keyChanged = syncedRef.current !== key;
    const untouched = lastSyncedRef.current === null || editText === lastSyncedRef.current;
    if (!keyChanged && !untouched) return;
    syncedRef.current = key;
    if (stored !== editText) setEditText(stored);
    lastSyncedRef.current = stored;
  }, [editId, segment, builtinText, seg, editText]);

  const isBuiltin = editId === 'builtin';
  const hit = items.find((t) => t.id === editId);
  const dirty = !isBuiltin && !!hit && editText !== hit.text;

  // 卸载（关面板 / 切段 remount）时把未保存的正文带走；名字必须一起带，
  // 只传 text 会让后端把模板名重置成「未命名模板」。落盘后通知父级刷新，
  // 否则重新挂载时拿到的还是刷新前的旧快照。
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const draftRef = useRef({ segment, editId, name: hit?.name || '', text: editText, dirty });
  draftRef.current = { segment, editId, name: hit?.name || '', text: editText, dirty };
  useEffect(() => () => {
    const d = draftRef.current;
    if (!d.dirty || d.editId === 'builtin' || !d.name) return;
    void savePromptTemplate({ segment: d.segment, id: d.editId, name: d.name, text: d.text })
      .then(() => onChangedRef.current())
      .catch(() => undefined);
  }, [segment]);

  const guard = (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    fn()
      .catch((e) => toast(String((e as Error).message || e)))
      .finally(() => setBusy(false));
  };

  /** 切到某条模板：先把当前草稿存掉，再启用目标（点行 = 选中并启用） */
  const selectRow = (id: string) =>
    guard(async () => {
      if (id === editId) return;
      if (dirty && hit) await savePromptTemplate({ segment, id: hit.id, name: hit.name, text: editText });
      await activatePromptTemplate(segment, id);
      setEditId(id);
      setRenamingId('');
      setRenameVal('');
      onChanged();
    });

  /** 保存当前用户模板正文 */
  const save = () =>
    guard(async () => {
      if (isBuiltin || !hit || !dirty) return;
      await savePromptTemplate({ segment, id: hit.id, name: hit.name, text: editText });
      toast('已保存');
      onChanged();
    });

  /** 列表末尾：以当前正文为底稿新建一条并启用，随即进入重命名 */
  const createNew = () =>
    guard(async () => {
      const base = isBuiltin ? builtinText : editText;
      // 顺序编号取「现有最大后缀 + 1」，删掉中间条目后不会撞名
      const stem = `${label} · 新模板`;
      let name = stem;
      if (items.some((t) => t.name === name)) {
        let n = 2;
        while (items.some((t) => t.name === `${stem} ${n}`)) n += 1;
        name = `${stem} ${n}`;
      }
      const r = await savePromptTemplate({ segment, name, text: base });
      const newId = String(r?.activeId || '');
      toast('已创建并启用新模板');
      onChanged();
      if (newId) {
        setEditId(newId);
        setRenamingId(newId);
        setRenameVal(name);
      }
    });

  const beginRename = (t: { id: string; name: string }) => {
    setRenamingId(t.id);
    setRenameVal(t.name);
  };

  const commitRename = (t: { id: string; name: string; text: string }) =>
    guard(async () => {
      const name = renameVal.trim() || t.name;
      // 重命名启用中的模板时，正文用编辑框里的最新内容，避免把未保存的修改冲掉
      const text = t.id === editId && !isBuiltin ? editText : t.text;
      await savePromptTemplate({ segment, id: t.id, name, text });
      setRenamingId('');
      toast('已重命名');
      onChanged();
    });

  // Ctrl/⌘+S 走全局 save-shortcut（window 捕获阶段会吞掉，组件内的 onKeyDown 收不到）。
  // 重命名输入框聚焦时优先提交改名，否则保存正文。
  const rootRef = useSaveScope(() => {
    if (renamingId) {
      const t = items.find((x) => x.id === renamingId);
      if (t) {
        void commitRename(t);
        return;
      }
    }
    void save();
  });

  const remove = (t: { id: string; name: string }) =>
    guard(async () => {
      if (!window.confirm(`删除模板「${t.name}」？删除后若它是启用项会回落到出厂内置。`)) return;
      await deletePromptTemplate(segment, t.id);
      if (renamingId === t.id) setRenamingId('');
      toast(activeId === t.id ? `已删除「${t.name}」，已回落到出厂内置` : `已删除「${t.name}」`);
      onChanged();
    });

  const rowProps = (id: string) => ({
    tabIndex: 0,
    'aria-current': activeId === id ? ('true' as const) : undefined,
    onClick: () => { void selectRow(id); },
    onKeyDown: (e: KeyboardEvent) => {
      // 行内输入框（重命名）的按键归输入框自己，不能被行级 Enter/Space 抢走
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        void selectRow(id);
      }
    },
  });

  const rowClass = (id: string) =>
    'ppt-tpl-row' + (editId === id ? ' is-on' : '') + (activeId === id ? ' is-active' : '');

  const actionsOf = (t: { id: string; name: string; text: string }) => (
    <span className='ppt-tpl-row-ops'>
      <button
        type='button'
        className='ppt-tpl-op'
        title='编辑名称'
        onClick={(e) => { e.stopPropagation(); beginRename(t); }}
      >
        重命名
      </button>
      <button
        type='button'
        className='ppt-tpl-op is-danger'
        title='删除这条模板'
        onClick={(e) => { e.stopPropagation(); void remove(t); }}
      >
        删除
      </button>
    </span>
  );

  return (
    <div className='ppt-tpl-mgr' ref={rootRef}>
      <div className='ppt-tpl-list'>
        <div className='ppt-tpl-list-head'>
          <span className='ppt-tpl-list-cap'>模板</span>
          <span className='ppt-tpl-list-hint'>点行即启用 · 末尾新建</span>
        </div>
        <div className='ppt-tpl-rows'>
          <div className={rowClass('builtin')} {...rowProps('builtin')}>
            <span className='ppt-tpl-dot' aria-hidden='true' />
            <span className='ppt-tpl-label'>出厂内置</span>
            <span className='ppt-tpl-pill'>只读</span>
            {activeId === 'builtin' && <span className='ppt-tpl-badge is-active'>启用中</span>}
          </div>

          {items.map((t) => (
            <div key={t.id} className={rowClass(t.id)} {...rowProps(t.id)}>
              <span className='ppt-tpl-dot' aria-hidden='true' />
              {renamingId === t.id ? (
                <span className='ppt-tpl-rename' onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  <input
                    className='ppt-tpl-rename-input'
                    value={renameVal}
                    autoFocus
                    aria-label='模板名称'
                    onChange={(e) => setRenameVal(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') void commitRename(t);
                      if (e.key === 'Escape') setRenamingId('');
                    }}
                  />
                  <button type='button' className='ppt-tpl-op is-icon' title='保存名称' aria-label='保存名称' onClick={() => void commitRename(t)}>
                    ✓
                  </button>
                  <button type='button' className='ppt-tpl-op is-icon' title='取消' aria-label='取消重命名' onClick={() => setRenamingId('')}>
                    ✕
                  </button>
                </span>
              ) : (
                <>
                  <span className='ppt-tpl-label' title={t.name}>{t.name}</span>
                  {activeId === t.id && <span className='ppt-tpl-badge is-active'>启用中</span>}
                  {actionsOf(t)}
                </>
              )}
            </div>
          ))}
        </div>
        <button type='button' className='ppt-tpl-new' disabled={busy} title='基于当前正文创建，创建后可改名' onClick={() => void createNew()}>
          <span className='ppt-tpl-plus' aria-hidden='true'>＋</span>
          创建新模板
        </button>
      </div>

      <div className='ppt-tpl-editor-head'>
        <span className='ppt-tpl-editor-cap'>正文</span>
        <span className='ppt-tpl-editor-name'>{isBuiltin ? '出厂内置' : hit?.name || '…'}</span>
        {isBuiltin && <span className='ppt-tpl-pill'>只读</span>}
        {isBuiltin
          ? activeId === 'builtin' && <span className='ppt-tpl-badge is-active'>启用中</span>
          : activeId === editId
            ? <span className='ppt-tpl-badge is-active'>启用中</span>
            : <span className='ppt-tpl-pill'>未启用</span>}
        {dirty && <span className='ppt-tpl-pill is-dirty'>未保存</span>}
      </div>

      <textarea
        className='ppt-tpl-area'
        value={editText}
        spellCheck={false}
        aria-label={`${label} 的模板正文${isBuiltin ? '（出厂，只读）' : ''}`}
        readOnly={isBuiltin}
        onChange={(e) => setEditText(e.target.value)}
      />

      <div className='ppt-tpl-foot'>
        <span className='ppt-ro-note'>
          {isBuiltin
            ? '出厂模板只读；点列表末尾「创建新模板」基于当前正文另存一份，可改名。'
            : '启用中的模板对交付实时生效；Ctrl/⌘+S 保存。'}
        </span>
        <span className='ppt-tpl-save-slot'>
          {isBuiltin ? (
            <Button variant='secondary' disabled={busy} title='基于出厂正文另存一份，可改名' onClick={() => void createNew()}>
              另存为副本
            </Button>
          ) : dirty ? (
            <Button variant='primary' disabled={busy} title='保存当前模板正文' onClick={() => void save()}>
              保存修改
            </Button>
          ) : (
            <span className='ppt-tpl-saved'>✓ 已保存</span>
          )}
        </span>
      </div>
    </div>
  );
}
