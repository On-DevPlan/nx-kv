// 仓库属性卡：网格化展示登记信息，名称 / 图标 / 类型 / 远程地址可就地快速编辑。
// 保存只发改动字段的 PATCH；key / 路径 / 持续 get 等低频项交给「完整编辑」弹窗。
import { useState } from 'react';
import type { ChangeEvent } from 'react';
import { Copyable } from '../../components/ui.jsx';
import { Button } from '../../components/button/index.jsx';
import { DocsEntry } from '../repos/repo-table.jsx';
import type { RepoRecord } from '../repos/repo-table.js';

interface Draft {
  name: string;
  icon: string;
  type: string;
  remote: string;
}

/** 仓库属性卡的入参。 */
export interface PropsCardProps {
  repo: RepoRecord;
  busy: boolean;
  onSave: (patch: { name?: string; icon?: string; type?: string; remote?: string }) => Promise<void>;
  onDocs: () => void;
}

export default function PropsCard({ repo, busy, onSave, onDocs }: PropsCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => toDraft(repo));

  const start = () => {
    setDraft(toDraft(repo));
    setEditing(true);
  };
  const save = async () => {
    await onSave({
      name: draft.name.trim(),
      icon: draft.icon.trim(),
      type: draft.type === 'ref' ? 'ref' : 'dev',
      remote: draft.remote.trim(),
    });
    setEditing(false);
  };
  const set = (k: keyof Draft) =>
    (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  const isRef = repo.type === 'ref';
  const loop = repo.getLoop;
  return (
    <section className="rp-rd-card" id="rp-rd-props">
      <header className="rp-rd-card-head">
        <h3>属性</h3>
        {editing ? (
          <span className="rp-rd-card-acts">
            <Button small onClick={() => setEditing(false)}>取消</Button>
            <Button small variant="primary" disabled={busy || !draft.name.trim()} onClick={() => void save()}>保存</Button>
          </span>
        ) : (
          <Button small onClick={start}>快速编辑</Button>
        )}
      </header>
      <div className="rp-rd-grid">
        <div className="rp-rd-cell">
          <span className="rp-rd-k">名称</span>
          {editing
            ? <input aria-label="名称" value={draft.name} onChange={set('name')} />
            : <span className="rp-rd-v">{repo.name}</span>}
        </div>
        <div className="rp-rd-cell">
          <span className="rp-rd-k">图标</span>
          {editing
            ? <input aria-label="图标" maxLength={8} placeholder="emoji 或单字符" value={draft.icon} onChange={set('icon')} />
            : <span className="rp-rd-v">{repo.icon || <span className="muted">默认</span>}</span>}
        </div>
        <div className="rp-rd-cell">
          <span className="rp-rd-k">类型</span>
          {editing ? (
            <select aria-label="类型" value={draft.type} onChange={set('type')}>
              <option value="dev">开发仓库</option>
              <option value="ref">参考仓库</option>
            </select>
          ) : (
            <span className="rp-rd-v">{isRef ? '参考仓库' : '开发仓库'}</span>
          )}
        </div>
        <div className="rp-rd-cell">
          <span className="rp-rd-k">key（全局身份）</span>
          <span className="rp-rd-v mono"><Copyable text={repo.key}>{repo.key}</Copyable></span>
        </div>
        <div className="rp-rd-cell rp-rd-wide">
          <span className="rp-rd-k">路径</span>
          <span className="rp-rd-v mono">
            <Copyable text={repo.path || ''} title="点击复制完整路径">{repo.path || '（无）'}</Copyable>
          </span>
        </div>
        <div className="rp-rd-cell rp-rd-wide">
          <span className="rp-rd-k">远程地址</span>
          {editing ? (
            <input aria-label="远程地址" spellCheck={false} placeholder="https://github.com/me/x.git"
              value={draft.remote} onChange={set('remote')} />
          ) : (
            <span className="rp-rd-v mono">
              {repo.remote
                ? <Copyable text={repo.remote} title="点击复制远程地址">{repo.remote}</Copyable>
                : <span className="muted">（无）</span>}
            </span>
          )}
        </div>
        <div className="rp-rd-cell">
          <span className="rp-rd-k">任务队列</span>
          <span className="rp-rd-v">{Number(repo.queueCount) || 0} 条队列 · {Number(repo.taskCount) || 0} 条任务</span>
        </div>
        <div className="rp-rd-cell">
          <span className="rp-rd-k">持续 get</span>
          <span className="rp-rd-v">
            {loop && loop.enabled
              ? `开启（无任务时阻塞 ${Number(loop.waitMinutes) || 10} 分钟）`
              : '关闭'}
          </span>
        </div>
        <div className="rp-rd-cell rp-rd-wide">
          <span className="rp-rd-k">项目描述</span>
          <span className="rp-rd-v">
            <DocsEntry docs={repo.descDocs} repoKey={repo.key} repoName={repo.name} onOpen={onDocs} />
          </span>
        </div>
      </div>
    </section>
  );
}

function toDraft(repo: RepoRecord): Draft {
  return {
    name: repo.name || '',
    icon: repo.icon || '',
    type: repo.type === 'ref' ? 'ref' : 'dev',
    remote: repo.remote || '',
  };
}
