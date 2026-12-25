// 目录要求表单的路径输入：一边输入一边在下方弹出「小看板」，直接点选目录 / 文件。
//
// 复用插件的 `/api/plugins/tree`：按输入里的父目录取一层子项，用最后一段做包含筛选。
// 输入路径不存在时给「创建目录 / 创建文件」两个按钮：相对路径落到仓库根（支持 a/b/c），
// 绝对路径（D:/…）跳过目录树，直接按原值创建。
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PluginClientApi, PluginTreeEntry, PluginTreeView } from '@nx-kv/plugin-sdk/client';

interface Props {
  api: PluginClientApi;
  repoKey: string;
  /** 组主题下切换仓库后，ctx 里的仓库根可能对不上，由面板传当前仓库的根。 */
  repoRoot: string;
  showHidden: boolean;
  value: string;
  disabled?: boolean;
  /** 完整文件树打开时先收起小看板，避免两层浮层重叠。 */
  hidden?: boolean;
  /** 新增表单打开时把光标直接落在路径输入上，少一次点击。 */
  autoFocus?: boolean;
  onChange: (next: string) => void;
  onPick: (path: string, title?: string) => void;
  onBrowse: () => void;
}

interface PathInfoView {
  exists?: boolean;
  type?: 'dir' | 'file' | '';
}

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

function codeOf(e: unknown): string {
  return String((e as { code?: string })?.code || '');
}

function isAbsolutePath(value: string): boolean {
  return /^([A-Za-z]:[\\/]|[\\/])/.test(value.trim());
}

function baseName(path: string): string {
  const parts = String(path || '').replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] || String(path || '');
}

/** 输入拆成「父目录 + 当前段」：`src/co` → dir=src, needle=co。 */
function splitPath(value: string): { dir: string; needle: string } {
  const text = String(value || '').replace(/\\/g, '/').trim();
  const at = text.lastIndexOf('/');
  if (at < 0) return { dir: '', needle: text };
  return { dir: text.slice(0, at), needle: text.slice(at + 1) };
}

export default function PathSuggest({
  api,
  repoKey,
  repoRoot,
  showHidden,
  value,
  disabled = false,
  hidden = false,
  autoFocus = false,
  onChange,
  onPick,
  onBrowse,
}: Props) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<PluginTreeEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<PathInfoView | null>(null);
  const [probing, setProbing] = useState(false);
  const [creating, setCreating] = useState<'' | 'dir' | 'file'>('');
  const [createError, setCreateError] = useState('');
  const cache = useRef(new Map<string, PluginTreeView>());

  const parsed = useMemo(() => splitPath(value), [value]);
  const absolute = isAbsolutePath(value);
  const trimmed = value.trim();

  // 路径是否存在由插件服务端查（绝对路径没有目录树可列），结果决定是否给「创建」按钮。
  useEffect(() => {
    if (!open || !trimmed || disabled || hidden) {
      setTarget(null);
      setProbing(false);
      return;
    }
    let alive = true;
    setProbing(true);
    const timer = setTimeout(() => {
      api
        .rpc<PathInfoView>('pathInfo', { repoKey, repoRoot, path: trimmed })
        .then((r) => {
          if (alive) setTarget({ exists: !!r?.exists, type: r?.type || '' });
        })
        .catch(() => {
          if (alive) setTarget(null);
        })
        .finally(() => {
          if (alive) setProbing(false);
        });
    }, 160);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, trimmed, disabled, hidden, repoKey, repoRoot, api]);

  useEffect(() => {
    if (!open || !repoKey || disabled || hidden || absolute || !trimmed) {
      setEntries([]);
      setLoading(false);
      setError('');
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError('');
      const key = `${showHidden ? '1' : '0'}:${parsed.dir}`;
      const cached = cache.current.get(key);
      const request = cached
        ? Promise.resolve(cached)
        : api.host.get<PluginTreeView>('/api/plugins/tree', {
            repoKey,
            path: parsed.dir,
            showHidden,
          });
      request
        .then((tree) => {
          cache.current.set(key, tree);
          if (!alive) return;
          const needle = parsed.needle.toLowerCase();
          setEntries(
            (tree.entries || [])
              .filter((entry) => !needle || entry.name.toLowerCase().includes(needle))
              .slice(0, 12),
          );
        })
        .catch((e) => {
          // 父目录还不存在是「待创建」而不是读取失败：不弹红字，创建按钮会兜住。
          if (alive && codeOf(e) !== 'NOT_FOUND') setError(msgOf(e));
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, 140);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, value, showHidden, repoKey, disabled, hidden, absolute, trimmed, parsed.dir, parsed.needle, api]);

  const showPanel = open && !hidden && !disabled;
  const showCreate = showPanel && !!trimmed && !!target && !target.exists;
  const existsLabel = target?.exists ? `路径已存在（${target.type === 'dir' ? '目录' : '文件'}）` : '';

  const create = async (kind: 'dir' | 'file') => {
    if (creating) return;
    setCreating(kind);
    setCreateError('');
    try {
      const created = await api.rpc<{ path?: string }>('pathCreate', {
        repoKey,
        repoRoot,
        path: trimmed,
        kind,
      });
      const next = String(created?.path || trimmed);
      cache.current.clear();
      onPick(next, baseName(next));
      setOpen(false);
      api.toast(kind === 'dir' ? `已创建目录：${next}` : `已创建文件：${next}`);
    } catch (e) {
      setCreateError(msgOf(e));
    } finally {
      setCreating('');
    }
  };

  return (
    <div className="daq-path-field">
      <input
        className="daq-input"
        value={value}
        maxLength={500}
        disabled={disabled}
        autoFocus={autoFocus}
        placeholder="目录或文件（输入即筛选，如 docs、src/index.ts）"
        onFocus={() => {
          // 聚焦不弹小看板：新增表单打开时光标已经在框里，一弹就把表单盖住了。
          // 真正开始输入再弹（下面 onChange 里 setOpen(true)）。
          setOpen(false);
        }}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onChange={(e) => {
          onChange(e.target.value);
          setCreateError('');
          setOpen(true);
        }}
      />
      {showPanel ? (
        <div className="daq-suggest" onMouseDown={(e) => e.preventDefault()}>
          <div className="daq-suggest-head">
            <span className="daq-suggest-dir">{absolute ? '绝对路径' : parsed.dir ? `${parsed.dir}/` : '仓库根'}</span>
            <span className="daq-suggest-count">
              {loading || probing ? '读取…' : absolute ? '' : `${entries.length} 项`}
            </span>
            <span className="daq-spacer" />
            <button
              type="button"
              className="btn ghost xs"
              onClick={() => {
                setOpen(false);
                onBrowse();
              }}
            >
              完整浏览
            </button>
          </div>
          {error ? <div className="daq-suggest-empty">读取失败：{error}</div> : null}
          {!error
            ? entries.map((entry) => (
                <button
                  type="button"
                  className="daq-suggest-row"
                  key={entry.path}
                  onClick={() => {
                    onPick(entry.path, entry.name);
                    setOpen(false);
                  }}
                >
                  <span className={`da-kind ${entry.type}`}>{entry.type === 'dir' ? '目录' : '文件'}</span>
                  <span className="daq-suggest-name">{entry.name}</span>
                  <span className="daq-suggest-path">{entry.path}</span>
                </button>
              ))
            : null}
          {!loading && !error && !absolute && entries.length === 0 && !showCreate ? (
            <div className="daq-suggest-empty">没有匹配项；可直接输入路径或点「完整浏览」。</div>
          ) : null}
          {existsLabel && !showCreate ? <div className="daq-suggest-empty">{existsLabel}</div> : null}
          {showCreate ? (
            <div className="daq-suggest-create">
              <span className="daq-suggest-create-label">
                {absolute ? '该路径不存在，可直接创建：' : '没有匹配项，可创建：'}
              </span>
              <button
                type="button"
                className="btn ghost xs daq-cta"
                disabled={!!creating}
                onClick={() => void create('dir')}
              >
                {creating === 'dir' ? '创建中…' : '创建目录'}
              </button>
              <button
                type="button"
                className="btn ghost xs daq-cta"
                disabled={!!creating}
                onClick={() => void create('file')}
              >
                {creating === 'file' ? '创建中…' : '创建文件'}
              </button>
            </div>
          ) : null}
          {createError ? <div className="daq-suggest-empty">创建失败：{createError}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
