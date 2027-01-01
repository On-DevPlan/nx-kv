// 仓库详情页的绑定关系卡：开发仓库的「所属分组 / 直接绑定的参考仓库」，
// 参考仓库的「关联分组 / 关联仓库」。卡片先展示当前关系（点名字跳对应页面），
// 右上角「编辑」展开候选清单，勾选即落库（即时增删，不攒表单）。
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../../components/button/index.jsx';
import type { BoardRecord, RepoRecord } from '../repos/repo-table.js';

/** 绑定卡的统一动作面（由页面注入）。 */
export interface BindActions {
  busy: boolean;
  onGo: (hash: string) => void;
  /** 开发仓库加入 / 移出分组（remove=true 摘除） */
  onAssignBoard: (boardId: string, remove: boolean) => Promise<void>;
  /** 参考仓库绑定 / 摘除（target 带 board 或 repo；remove=true 摘除） */
  onBindRef: (refKey: string, target: { board?: string[]; repo?: string[] }, remove: boolean) => Promise<void>;
}

const groupHash = (id: string) => '#/group/' + encodeURIComponent(id);
const repoHash = (key: string) => '#/repo/' + encodeURIComponent(key);

/** 一个「名字（可点跳转） + 摘除」的已绑定行。 */
function LinkedRow({ label, name, onGo, onRemove, busy, removeTitle }: {
  label: string;
  name: string;
  onGo: () => void;
  onRemove: () => void;
  busy: boolean;
  removeTitle: string;
}) {
  return (
    <div className="rp-rd-cell">
      <span className="rp-rd-k">{label}</span>
      <span className="rp-rd-v rp-rd-inline">
        <button type="button" className="rp-rd-link" title={`跳到 ${name}`} onClick={onGo}>{name}</button>
        <button type="button" className="rp-rd-x" title={removeTitle} disabled={busy} onClick={onRemove}>摘除</button>
      </span>
    </div>
  );
}

/** 候选清单：勾选 = 绑定，取消 = 摘除。 */
function PickList({ items, checked, busy, onToggle, empty }: {
  items: Array<{ key: string; name: string; sub?: string }>;
  checked: Set<string>;
  busy: boolean;
  onToggle: (key: string, want: boolean) => void;
  empty: string;
}) {
  if (!items.length) return <span className="muted">{empty}</span>;
  return (
    <div className="rp-rd-checks">
      {items.map((it) => (
        <label className="rp-rd-check" key={it.key}>
          <input type="checkbox" checked={checked.has(it.key)} disabled={busy}
            onChange={(e) => onToggle(it.key, e.target.checked)} />
          <span>{it.name}</span>
          {it.sub ? <span className="muted mono rp-rd-check-sub">{it.sub}</span> : null}
        </label>
      ))}
    </div>
  );
}

function Card({ id, title, count, editing, onEdit, children }: {
  id: string;
  title: string;
  count: number;
  editing: boolean;
  onEdit: () => void;
  children: ReactNode;
}) {
  return (
    <section className="rp-rd-card" id={id}>
      <header className="rp-rd-card-head">
        <h3>{title} <span className="rp-rd-card-n">{count}</span></h3>
        <Button small onClick={onEdit}>{editing ? '完成' : '编辑'}</Button>
      </header>
      <div className="rp-rd-grid">{children}</div>
    </section>
  );
}

/** 开发仓库：所属分组（可加入 / 移出，点组名跳组 topic 页）。 */
export function DevGroupCard({ repo, boards, actions }: { repo: RepoRecord; boards: BoardRecord[]; actions: BindActions }) {
  const [editing, setEditing] = useState(false);
  const own = repo.boards || [];
  const mine = new Set(own.map((b) => b.id));
  return (
    <Card id="rp-rd-groups" title="所属分组" count={own.length} editing={editing} onEdit={() => setEditing((v) => !v)}>
      {own.map((b) => (
        <LinkedRow key={b.id} label="分组" name={b.name} busy={actions.busy}
          onGo={() => actions.onGo(groupHash(b.id))}
          removeTitle={`从分组「${b.name}」移出（仓库本体不动）`}
          onRemove={() => void actions.onAssignBoard(b.id, true)} />
      ))}
      {!own.length ? <div className="rp-rd-cell rp-rd-wide"><span className="muted">还没有加入任何分组</span></div> : null}
      {editing ? (
        <div className="rp-rd-cell rp-rd-wide">
          <span className="rp-rd-k">加入 / 移出分组（勾选即生效）</span>
          <PickList
            items={boards.map((b) => ({ key: b.id, name: b.name }))}
            checked={mine}
            busy={actions.busy}
            onToggle={(id, want) => void actions.onAssignBoard(id, !want)}
            empty="还没有分组，先去仓库管理页新建一个"
          />
        </div>
      ) : null}
    </Card>
  );
}

/** 开发仓库：直接绑定的参考仓库（仓库级，不折算组级）。 */
export function DevRefCard({ repo, refRepos, actions }: {
  repo: RepoRecord;
  refRepos: RepoRecord[];
  actions: BindActions;
}) {
  const [editing, setEditing] = useState(false);
  const linkedIds = new Set((repo.linked || [])
    .filter((l) => l && l.kind === 'ref')
    .map((l) => String(l.id)));
  const mine = refRepos.filter((r) => linkedIds.has(r.key));
  const mineKeys = new Set(mine.map((r) => r.key));
  return (
    <Card id="rp-rd-refs" title="直接绑定的参考仓库" count={mine.length} editing={editing} onEdit={() => setEditing((v) => !v)}>
      {mine.map((r) => (
        <LinkedRow key={r.key} label="参考" name={r.name} busy={actions.busy}
          onGo={() => actions.onGo(repoHash(r.key))}
          removeTitle={`从「${repo.name}」摘除这条参考绑定（不影响组级绑定）`}
          onRemove={() => void actions.onBindRef(r.key, { repo: [repo.key] }, true)} />
      ))}
      {!mine.length ? <div className="rp-rd-cell rp-rd-wide"><span className="muted">没有直接绑定的参考仓库</span></div> : null}
      {editing ? (
        <div className="rp-rd-cell rp-rd-wide">
          <span className="rp-rd-k">绑定 / 摘除参考仓库（只作用于本仓库）</span>
          <PickList
            items={refRepos.map((r) => ({ key: r.key, name: r.name, sub: r.key }))}
            checked={mineKeys}
            busy={actions.busy}
            onToggle={(refKey, want) => void actions.onBindRef(refKey, { repo: [repo.key] }, !want)}
            empty="还没有参考仓库"
          />
        </div>
      ) : null}
    </Card>
  );
}

/** 参考仓库：关联分组（组级共享绑定，反向查 board.refs）。 */
export function RefGroupCard({ repo, boards, actions }: { repo: RepoRecord; boards: BoardRecord[]; actions: BindActions }) {
  const [editing, setEditing] = useState(false);
  const mine = boards.filter((b) => (b.refs || []).some((l) => l.id === repo.key));
  const mineIds = new Set(mine.map((b) => b.id));
  return (
    <Card id="rp-rd-groups" title="关联分组" count={mine.length} editing={editing} onEdit={() => setEditing((v) => !v)}>
      {mine.map((b) => (
        <LinkedRow key={b.id} label="分组" name={b.name} busy={actions.busy}
          onGo={() => actions.onGo(groupHash(b.id))}
          removeTitle={`从分组「${b.name}」摘除这条参考绑定（不影响仓库级绑定）`}
          onRemove={() => void actions.onBindRef(repo.key, { board: [b.id] }, true)} />
      ))}
      {!mine.length ? <div className="rp-rd-cell rp-rd-wide"><span className="muted">还没有绑定到任何分组</span></div> : null}
      {editing ? (
        <div className="rp-rd-cell rp-rd-wide">
          <span className="rp-rd-k">绑定 / 摘除分组（组内共享）</span>
          <PickList
            items={boards.map((b) => ({ key: b.id, name: b.name }))}
            checked={mineIds}
            busy={actions.busy}
            onToggle={(id, want) => void actions.onBindRef(repo.key, { board: [id] }, !want)}
            empty="还没有分组"
          />
        </div>
      ) : null}
    </Card>
  );
}

/** 参考仓库：关联仓库（直接绑在它身上的开发仓库，反向查 repo.linked）。 */
export function RefRepoCard({ repo, devRepos, actions }: {
  repo: RepoRecord;
  devRepos: RepoRecord[];
  actions: BindActions;
}) {
  const [editing, setEditing] = useState(false);
  const mine = devRepos.filter((d) => (d.linked || []).some((l) => l && l.kind === 'ref' && String(l.id) === repo.key));
  const mineKeys = new Set(mine.map((d) => d.key));
  return (
    <Card id="rp-rd-repos" title="关联仓库" count={mine.length} editing={editing} onEdit={() => setEditing((v) => !v)}>
      {mine.map((d) => (
        <LinkedRow key={d.key} label="仓库" name={d.name} busy={actions.busy}
          onGo={() => actions.onGo(repoHash(d.key))}
          removeTitle={`从「${d.name}」摘除这条参考绑定（不影响组级绑定）`}
          onRemove={() => void actions.onBindRef(repo.key, { repo: [d.key] }, true)} />
      ))}
      {!mine.length ? <div className="rp-rd-cell rp-rd-wide"><span className="muted">还没有直接绑定到开发仓库</span></div> : null}
      {editing ? (
        <div className="rp-rd-cell rp-rd-wide">
          <span className="rp-rd-k">绑定 / 摘除开发仓库（仓库级）</span>
          <PickList
            items={devRepos.map((d) => ({ key: d.key, name: d.name, sub: d.key }))}
            checked={mineKeys}
            busy={actions.busy}
            onToggle={(repoKey, want) => void actions.onBindRef(repo.key, { repo: [repoKey] }, !want)}
            empty="还没有开发仓库"
          />
        </div>
      ) : null}
    </Card>
  );
}
