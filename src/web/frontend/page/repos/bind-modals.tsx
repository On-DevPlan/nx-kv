// 绑定关系弹窗：开发仓库侧绑定（把参考仓库绑到「这个仓库」自己，仓库级）。
// 组级绑定（组内共享）在参考仓库面板的「绑定…」里管；两类并存、互不折算。
import { useState } from 'react';
import { bindRef } from './api.js';
import { useGuard, useToast } from '../../components/toast/index.jsx';
import { Modal } from '../../components/popup/index.jsx';
import { Button } from '../../components/button/index.jsx';
import { ListSearch } from '../../components/list-search.jsx';
import { filterByKeyword } from '../../modules/list-filter.js';
import type { GroupRefChip, RepoRecord } from './repo-table.js';

export default function BindRepoModal({ repo, refRepos, currentRefs, sharedRefs, onClose, onSaved }: {
  repo: RepoRecord;
  refRepos: RepoRecord[];
  currentRefs: { key: string }[];
  /** 所属组绑定的参考（组内共享，只读提示，不在本弹窗改） */
  sharedRefs?: GroupRefChip[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const guard = useGuard();
  const toast = useToast();
  const [sel, setSel] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const x of currentRefs || []) init[x.key] = true;
    return init;
  });
  // #149：参考仓库勾选列表的关键词过滤
  const [q, setQ] = useState('');
  const shownRefRepos = filterByKeyword(refRepos, q, (r) => [r.name, r.key, r.desc]);

  // 保存 = 对比本仓库当前的仓库级绑定，加/摘各一批（只动仓库级）
  const save = () => guard(async () => {
    if (!repo.key) {
      toast('这个仓库还没有 key，无法绑定');
      return;
    }
    const current = new Set((currentRefs || []).map((x) => x.key));
    const want = new Set(Object.keys(sel).filter((k) => sel[k]));
    for (const rid of want) {
      if (current.has(rid)) continue;
      await bindRef({ id: rid, repo: [repo.key] });
    }
    for (const rid of current) {
      if (want.has(rid)) continue;
      await bindRef({ id: rid, repo: [repo.key], remove: true });
    }
    onClose();
    await onSaved();
  });

  return (
    <Modal title={`「${repo.name}」的参考仓库`} onClose={onClose}>
      <div className="form-grid">
        <div className="form-field">
          <div className="form-hint">
            勾选 = 绑定到「{repo.name}」这个仓库自己（仓库级，只对它生效，不写组）。
          </div>
          <div className="rp-pick-list">
            <div className="rp-pick-group">
              <span className="rp-pick-group-label">参考仓库</span>
              {refRepos.length > 1 ? (
                <ListSearch
                  value={q}
                  onChange={setQ}
                  placeholder="搜索参考仓库…"
                  title="过滤参考仓库"
                  count={shownRefRepos.length}
                  className="wide"
                />
              ) : null}
              {shownRefRepos.map((r) => (
                <label className="rp-pick-item" key={r.key}>
                  <input type="checkbox" checked={!!sel[r.key]}
                    onChange={(e) => setSel((m) => ({ ...m, [r.key]: e.target.checked }))} />
                  <span title={r.remote || ''}>{r.name}</span>
                  {r.desc ? <span className="muted rp-pick-desc">{r.desc}</span> : null}
                </label>
              ))}
              {!refRepos.length ? <span className="muted">（还没有参考仓库 —— 先在参考面板里克隆）</span>
                : !shownRefRepos.length ? <span className="muted">（没有匹配的参考仓库）</span> : null}
            </div>
          </div>
          {sharedRefs && sharedRefs.length ? (
            <div className="form-hint">
              组内共享的参考（组级，去对应组或参考仓库面板里改）：{sharedRefs.map((x) => x.name).join('、')}
            </div>
          ) : null}
        </div>
        <div className="form-acts">
          <Button  onClick={onClose}>取消</Button>
          <Button  onClick={save}>保存绑定</Button>
        </div>
      </div>
    </Modal>
  );
}
