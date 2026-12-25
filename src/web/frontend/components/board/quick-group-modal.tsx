// 快速成组（仓库行菜单入口）：一步填看板名、勾要拉入的仓库，建组后一并加入。
// 建组 / 加成员走既有 board.add / board.assign（后端各自编排队列），
// 末尾再同步一次队列，把新组缺的 topic 补齐。
import { useMemo, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { Modal } from '../popup/index.jsx';
import { Button } from '../button/index.jsx';
import { Icon } from '../icons.jsx';
import { useGuard, useToast } from '../toast/index.jsx';
import { parentPath } from './member-picker.js';
import type { RepoRow } from '../../types.js';

export interface QuickGroupSource {
  key: string;
  name?: string;
}

export interface QuickGroupModalProps {
  /** 从哪条仓库行进来：它必在组里（自动勾选且不可取消） */
  source: QuickGroupSource;
  repos?: RepoRow[];
  onClose: () => void;
  /** 建组完成后刷新（看板清单 + 本机队列） */
  onDone?: () => void | Promise<void>;
}

const hit = (q: string, r: RepoRow): boolean =>
  !q || [r.name, r.key, r.path, r.desc].some((t) => String(t || '').toLowerCase().includes(q));

export default function QuickGroupModal({ source, repos = [], onClose, onDone }: QuickGroupModalProps) {
  const toast = useToast();
  const guard = useGuard();
  const [name, setName] = useState('');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const candidates = useMemo(() => {
    // 参考仓库不进组（与成员选择器同一口径）；源仓库不在清单里也补一行
    const dev = repos.filter((r) => (r.type || 'dev') !== 'ref');
    if (dev.some((r) => r.key === source.key)) return dev;
    return [{ key: source.key, name: source.name || source.key }, ...dev];
  }, [repos, source.key, source.name]);

  const query = q.trim().toLowerCase();
  const shown = useMemo(() => candidates.filter((r) => hit(query, r)), [candidates, query]);
  const keys = useMemo(
    () => candidates.filter((r) => r.key === source.key || picked[r.key]).map((r) => r.key),
    [candidates, picked, source.key]
  );

  const submit = () => guard(async () => {
    const nm = name.trim();
    if (!nm || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const created = await api<{ id?: string; key?: string }>('/api/boards', { method: 'POST', body: { name: nm } });
      const boardId = String(created?.id || created?.key || nm);
      const failed: string[] = [];
      for (const key of keys) {
        try {
          await api('/api/boards/assign', { method: 'POST', body: { id: key, board: boardId } });
        } catch (e) {
          failed.push(String((e as Error)?.message || e));
        }
      }
      // 幂等补 topic；失败不拦主流程
      await api('/api/localtask/queues/sync', { method: 'POST', body: {} }).catch(() => undefined);
      await onDone?.();
      toast(failed.length
        ? `已建看板「${nm}」，但 ${failed.length} 个仓库没进去：${failed[0]}`
        : `已建看板「${nm}」并加入 ${keys.length} 个仓库`);
      onClose();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  });

  return (
    <Modal title={`快速成组 · ${source.name || source.key}`} onClose={onClose} busy={busy} size="lg" className="rp-mp-box">
      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="qg-name">看板名称 *</label>
          <input
            id="qg-name"
            autoFocus
            spellCheck="false"
            placeholder="看板名，如 前端 / nx 家族"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>拉入的仓库</label>
          <div className="rp-mp-search">
            <Icon name="search" size={13} />
            <input
              value={q}
              placeholder="搜仓库名 / 路径 / 描述"
              aria-label="搜索仓库"
              onChange={(e) => setQ(e.target.value)}
            />
            <span className="rp-mp-count">{shown.length} 个 · 已选 {keys.length}</span>
          </div>
          <div className="rp-pick-list qg-list">
            <div className="rp-pick-group">
              {shown.map((r) => {
                const isSource = r.key === source.key;
                const on = isSource || !!picked[r.key];
                return (
                  <label className={'rp-mp-row qg-row' + (on ? ' on' : '')} key={r.key}>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={isSource || busy}
                      onChange={(e) => setPicked((m) => ({ ...m, [r.key]: e.target.checked }))}
                    />
                    <span className="rp-mp-name">{r.name || r.key}</span>
                    <span className="rp-mp-sub mono" title={r.path || ''}>{parentPath(r)}</span>
                    {isSource ? <span className="rp-mp-meta">当前仓库</span> : null}
                  </label>
                );
              })}
              {!shown.length ? <div className="rp-mp-empty">没有匹配的仓库</div> : null}
            </div>
          </div>
          <div className="form-hint">只列开发仓库；当前仓库自动加入，勾选其他仓库一起成组。</div>
        </div>
        <div className="form-acts">
          <Button onClick={onClose} disabled={busy}>取消</Button>
          <Button disabled={!name.trim() || busy} onClick={submit}>
            {busy ? '成组中…' : `成组（${keys.length} 个仓库）`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
