// 快速加入组（仓库行菜单入口）：挑已有看板，把当前仓库加进去（可多选）。
// 归属是复制不是移动：只加不移，仓库已属的其他看板不动；已在的组只读。
import { useMemo, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { Modal } from '../popup/index.jsx';
import { Button } from '../button/index.jsx';
import { Icon } from '../icons.jsx';
import { useGuard, useToast } from '../toast/index.jsx';
import type { BoardRow } from '../../types.js';

export interface QuickJoinSource {
  key: string;
  name?: string;
}

export interface QuickJoinModalProps {
  /** 要加入分组的仓库（从哪条仓库行进来） */
  source: QuickJoinSource;
  /** 全部看板（侧栏同一份清单，成员在 repos[].key 里） */
  boards?: BoardRow[] | null;
  onClose: () => void;
  /** 归属变更后刷新（看板清单 + 本机队列） */
  onDone?: () => void | Promise<void>;
}

const hit = (q: string, b: BoardRow): boolean =>
  !q || [b.name, b.desc].some((t) => String(t || '').toLowerCase().includes(q));

const hasRepo = (b: BoardRow, key: string): boolean =>
  ((b.repos || []) as Array<{ key?: string }>).some((m) => String(m.key || '') === key);

const memberCount = (b: BoardRow): number => ((b.repos || []) as unknown[]).length;

export default function QuickJoinModal({ source, boards, onClose, onDone }: QuickJoinModalProps) {
  const toast = useToast();
  const guard = useGuard();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const list = useMemo(() => (boards || []).filter((b) => !!b && !!b.id), [boards]);
  const query = q.trim().toLowerCase();
  const shown = useMemo(() => list.filter((b) => hit(query, b)), [list, query]);
  const pickedIds = useMemo(
    () => list.filter((b) => picked[b.id] && !hasRepo(b, source.key)).map((b) => b.id),
    [list, picked, source.key]
  );

  const submit = () => guard(async () => {
    if (!pickedIds.length || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const targets = list.filter((b) => pickedIds.includes(b.id));
      const done: string[] = [];
      const failed: string[] = [];
      for (const b of targets) {
        try {
          await api('/api/boards/assign', { method: 'POST', body: { id: source.key, board: b.id } });
          done.push(b.name || b.id);
        } catch (e) {
          failed.push(String((e as Error)?.message || e));
        }
      }
      // 一个都没进：留在弹窗里，不假装成功
      if (!done.length) {
        toast(`加入失败：${failed[0] || '未知错误'}`);
        return;
      }
      await onDone?.();
      toast(failed.length
        ? `已加入 ${done.length} 个看板，${failed.length} 个失败：${failed[0]}`
        : `已加入看板：${done.join('、')}`);
      onClose();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  });

  return (
    <Modal title={`快速加入组 · ${source.name || source.key}`} onClose={onClose} busy={busy} size="lg" className="rp-mp-box">
      <div className="form-grid">
        <div className="form-field">
          <label>加入哪个组（可多选）</label>
          <div className="rp-mp-search">
            <Icon name="search" size={13} />
            <input
              autoFocus
              value={q}
              placeholder="搜分组名 / 描述"
              aria-label="搜索分组"
              onChange={(e) => setQ(e.target.value)}
            />
            <span className="rp-mp-count">{shown.length} 个 · 已选 {pickedIds.length}</span>
          </div>
          <div className="rp-pick-list qg-list">
            <div className="rp-pick-group">
              {shown.map((b) => {
                const already = hasRepo(b, source.key);
                const on = already || !!picked[b.id];
                return (
                  <label className={'rp-mp-row qg-row' + (on ? ' on' : '')} key={b.id}>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={already || busy}
                      onChange={(e) => setPicked((m) => ({ ...m, [b.id]: e.target.checked }))}
                    />
                    <span className="rp-mp-name">{b.name || b.id}</span>
                    <span className="rp-mp-sub">{b.desc || ''}</span>
                    <span className="rp-mp-meta">{memberCount(b)} 个成员</span>
                    {already ? <span className="rp-mp-meta">已在组内</span> : null}
                  </label>
                );
              })}
              {!shown.length ? (
                <div className="rp-mp-empty">
                  {list.length ? '没有匹配的分组' : '还没有分组，先用「快速成组」建一个'}
                </div>
              ) : null}
            </div>
          </div>
          <div className="form-hint">只加入、不移动：仓库已有的其他分组不受影响。</div>
        </div>
        <div className="form-acts">
          <Button onClick={onClose} disabled={busy}>取消</Button>
          <Button disabled={!pickedIds.length || busy} onClick={submit}>
            {busy ? '加入中…' : `加入（${pickedIds.length} 个组）`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
