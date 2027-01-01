// 单个仓库的属性页（#/repo/<repoKey>）：仓库管理页之下的再深一层，占满主内容区。
//
// 纵向铺开：属性网格（可就地快速编辑）→ 绑定关系卡（开发仓库看所属分组 + 直接绑定的参考；
// 参考仓库看关联分组 + 关联仓库）→ 页头动作（打开工作台 / 文件管理器 / 同步 / 完整编辑）。
import RouteBreadcrumb from '../../components/layout/route-crumb.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app-context.jsx';
import { useGuard, useToast } from '../../components/toast/index.jsx';
import { Button } from '../../components/button/index.jsx';
import { openPanel } from '../../workspace.js';
import RepoFormModal from '../repos/repo-form-modal.jsx';
import { repoIdOf } from '../repos/repo-table.jsx';
import type { BoardRecord, RepoRecord } from '../repos/repo-table.js';
import { IconRefRepo, IconRepo } from '../repos/icons.jsx';
import {
  assignBoard,
  bindRef,
  ensureTopic,
  listBoards,
  listRepos,
  openRepo,
  refSync,
  updateRepo,
} from './api.js';
import PropsCard from './props-card.jsx';
import { DevGroupCard, DevRefCard, RefGroupCard, RefRepoCard } from './bindings-card.jsx';

export default function RepoDetail({ repoKey }: { repoKey?: string }) {
  const app = useApp();
  const toast = useToast();
  const guard = useGuard();
  const [repos, setRepos] = useState<RepoRecord[] | null>(null);
  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    const [rs, bs] = await Promise.all([
      listRepos().catch(() => [] as RepoRecord[]),
      listBoards().catch(() => null),
    ]);
    setRepos(rs || []);
    setBoards((bs && bs.boards) || []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  /** 改动后本页与全局壳（侧栏仓库 / 看板 / 队列）一起刷新。 */
  const refreshAll = useCallback(async () => {
    await Promise.all([load(), app.refreshRepos?.(), app.refreshLocal?.()]);
  }, [load, app]);

  /** 在途守卫：关系勾选连点时只放行一次，失败走全局 toast。 */
  const run = useCallback(async (fn: () => Promise<void>): Promise<void> => {
    await guard(async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        await fn();
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    });
  }, [guard]);

  const key = String(repoKey || '');
  const repo = useMemo(
    () => (repos || []).find((r) => r.key === key || r.id === key) || null,
    [repos, key]
  );
  const devRepos = useMemo(() => (repos || []).filter((r) => (r.type || 'dev') !== 'ref'), [repos]);
  const refRepos = useMemo(() => (repos || []).filter((r) => r.type === 'ref'), [repos]);
  // 仓库名下的任务队列（工作台按 topicKey 寻址）：没有就点按钮时现场登记
  const topic = useMemo(() => {
    if (!repo) return null;
    return (app.rows || []).find((t) => t && t.repo && (t.repo.id === repo.id || t.repo.key === repo.key)) || null;
  }, [app.rows, repo]);

  if (repos === null) {
    return (
      <div className="rp-page rp-v2 rp-rd">
        <RouteBreadcrumb />
        <div className="muted" style={{ padding: 20 }}>读取中…</div>
      </div>
    );
  }
  if (!repo) {
    return (
      <div className="rp-page rp-v2 rp-rd">
        <RouteBreadcrumb repoName={key} />
        <div className="rp-rd-missing">
          <div className="rp-rd-missing-t">找不到这个仓库：{key || '（空 key）'}</div>
          <div className="muted">它可能已被改名或从登记里移除。</div>
          <Button onClick={() => app.onNavigate?.('#/repos')}>回到仓库管理</Button>
        </div>
      </div>
    );
  }

  const isRef = repo.type === 'ref';
  const id = repoIdOf(repo);

  const openTopic = () => {
    if (topic && topic.key) {
      app.onNavigate?.('#/dir/' + encodeURIComponent(topic.key));
      return;
    }
    if (!repo.path) {
      toast('这个仓库没有目录路径，无法创建任务队列');
      return;
    }
    void run(async () => {
      const res = await ensureTopic(repo.path || '');
      await app.refreshLocal?.();
      if (res && res.key) app.onNavigate?.('#/dir/' + encodeURIComponent(res.key));
    });
  };

  const openExplorer = () => guard(async () => {
    await openRepo({ id });
  });

  const openDocs = () => {
    const m = app.model;
    if (!m) {
      toast('工作区不可用，无法打开文档列表');
      return;
    }
    openPanel(m, {
      component: 'refs',
      name: '文档列表',
      config: { repoKey: repo.key || '', repoName: repo.name || '', scope: 'repo' },
      location: 'right',
    });
  };

  const syncSelf = () => run(async () => {
    const d = await refSync({ id });
    toast(d.status === 'updated' ? `已更新: ${d.name}` : d.status === 'upToDate' ? `${d.name} 已是最新` : `${d.name}: ${d.status} ${d.output || ''}`);
  });

  const saveProps = (patch: { name?: string; icon?: string; type?: string; remote?: string }) => run(async () => {
    await updateRepo(id, patch);
    toast('已保存仓库属性');
    await refreshAll();
  });

  const actions = {
    busy,
    onGo: (hash: string) => app.onNavigate?.(hash),
    onAssignBoard: (boardId: string, remove: boolean) => run(async () => {
      await assignBoard({ id, board: boardId, remove });
      toast(remove ? '已移出分组' : '已加入分组');
      await refreshAll();
    }),
    onBindRef: (refKey: string, target: { board?: string[]; repo?: string[] }, remove: boolean) => run(async () => {
      await bindRef({ id: refKey, ...target, remove });
      toast(remove ? '已摘除绑定' : '已绑定');
      await refreshAll();
    }),
  };

  return (
    <div className="rp-page rp-v2 rp-rd">
      <RouteBreadcrumb repoName={repo.name} />
      <div className="page-head rp-head rp-rd-head">
        <div className="title-block">
          <h2>
            <span className="rp-rd-ico" aria-hidden>{repo.icon || (isRef ? <IconRefRepo size={20} /> : <IconRepo size={20} />)}</span>
            <span className="rp-rd-title-text">{repo.name}</span>
            <span className={'rp-rd-type' + (isRef ? ' ref' : '')}>{isRef ? '参考仓库' : '开发仓库'}</span>
          </h2>
          <div className="rp-rd-sub mono">{repo.key}</div>
        </div>
        <div className="acts rp-rd-acts">
          <Button onClick={() => app.onNavigate?.('#/repos')}>仓库管理</Button>
          <Button onClick={openTopic}>{topic ? '打开工作台' : '创建并打开工作台'}</Button>
          <Button onClick={() => void openExplorer()}>在文件资源管理器中打开</Button>
          {isRef ? <Button disabled={busy} onClick={() => void syncSelf()}>同步</Button> : null}
          <Button onClick={() => setEditOpen(true)}>完整编辑…</Button>
        </div>
      </div>

      <div className="rp-rd-cards">
        <PropsCard key={repo.key} repo={repo} busy={busy} onSave={saveProps} onDocs={openDocs} />
        {isRef ? (
          <>
            <RefGroupCard repo={repo} boards={boards} actions={actions} />
            <RefRepoCard repo={repo} devRepos={devRepos} actions={actions} />
          </>
        ) : (
          <>
            <DevGroupCard repo={repo} boards={boards} actions={actions} />
            <DevRefCard repo={repo} refRepos={refRepos} actions={actions} />
          </>
        )}
      </div>

      {editOpen ? (
        <RepoFormModal
          editing={id}
          repos={repos}
          onClose={() => setEditOpen(false)}
          onSaved={refreshAll}
        />
      ) : null}
    </div>
  );
}
