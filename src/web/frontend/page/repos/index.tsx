// 仓库管理页（#143 重构）：**组 = 分支**，页面按「分支 × 区块」组织。
//
// 用户口径：组 = 分支（与 main 并列），开发仓库是主分支；表里不显示分组列，
// 属于哪些组由「切到那个分支能看见它」表达；main 三块 = 仓库 / 参考仓库 /
// 文档（含孤儿 ref）；组里没有文档区块，右侧「文档 N」按钮开组文档列表；
// 没有组的落进前端虚拟分支 default（不落库）。
//
// 版面：头部 → 分支信息条 → 区块切换条 → 当前区块；视图区块拆在同目录兄弟文件
// （branch-picker / block-tabs / repo-table / ref-block / doc-block / pending-section /
// ref-panel / board-admin / repo-form-modal / bind-modals / remote-modal）。
import RouteBreadcrumb from '../../components/layout/route-crumb.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { assignBoard, bindRef, createBoard, fetchRefCheck, listBoards, listDocs, listRepos, openRepo, refSync, syncQueues, type RefCheckPayload } from './api.js';
import { useGuard, useToast } from '../../components/toast/index.jsx';
import { RowMenu, useDialog } from '../../components/popup/index.jsx';
import MemberPicker from '../../components/board/member-picker.jsx';
import TransferPanel from '../../components/repos/transfer-panel.jsx';
import ToolActsBar from '../../components/tool-acts/bar.jsx';
import { openPanel } from '../../workspace.js';
import { useApp } from '../../app-context.jsx';
import { onDocsChanged } from '../../modules/md/doc-bus.js';
import RepoTable, { repoIdOf } from './repo-table.jsx';
import { useReposDerive } from './use-repos-derive.js';
import type {
  BoardRecord,
  BoardsPayload,
  RefCheckMap,
  RefCheckRow,
  RepoActs,
  RepoRecord,
  ReposReload,
} from './repo-table.js';
import BranchPicker, { BRANCH_DEFAULT, BRANCH_MAIN } from './branch-picker.jsx';
import WorkspaceExportModal from '../../components/repos/workspace-export-modal.js';
import { loadBranchPref, saveBranchPref } from './branch-persist.js';
import BlockTabs, { RpSearch, type BlockTab } from './block-tabs.jsx';
import RefBlock from './ref-block.jsx';
import DocBlock from './doc-block.jsx';
import SearchResults from './search-results.jsx';
import PendingSection from './pending-section.jsx';
import RefPanel from './ref-panel.jsx';
import BoardAdminModal from './board-admin.jsx';
import { useRepoDelete } from './use-repo-delete.jsx';
import RepoFormModal from './repo-form-modal.jsx';
import BindRepoModal from './bind-modals.jsx';
import RemoteModal from './remote-modal.jsx';
import { IconBranch, IconDoc, IconDocs, IconOpen, IconRefRepo, IconRepo, IconSync, IconUsers } from './icons.jsx';

/** 一块的内容：仓库 / 参考仓库 / 文档（组分支里没有 docs）。 */
type BlockId = 'repos' | 'refs' | 'docs';

export default function ReposView() {
  const guard = useGuard();
  const toast = useToast();
  const { dialog, node: dialogNode } = useDialog();
  const app = useApp();

  // docCount / docTick（刷新计数）特意放在数据面之前：loadDocCount 的 effect 依赖
  // docTick，声明顺序反了会 TDZ。
  const [docCount, setDocCount] = useState<number | null>(null);
  /** 当前关键词命中的文档数（检索结果头与检索框上的数字） */
  const [docShown, setDocShown] = useState(0);
  /** 分页表格要定位的行：从文档徽标 / 参考仓库跳过来时，先翻到它所在那页 */
  const [focusRepo, setFocusRepo] = useState('');
  const [docTick, setDocTick] = useState(0);

  // ---- 数据面：仓库中心清单（扁平；每条带 boards）+ 看板 + 参考检查 ----
  const [repos, setRepos] = useState<RepoRecord[]>([]);
  const [boards, setBoards] = useState<BoardsPayload | null>(null); // { boards: [...], unassigned: [...] }
  const [refCheck, setRefCheck] = useState<RefCheckPayload | null>(null);
  const loadRepos = useCallback(async () => {
    setRepos((await listRepos().catch(() => [])) || []);
  }, []);
  const loadBoards = useCallback(async () => {
    setBoards(await listBoards().catch(() => null));
  }, []);
  const loadRefCheck = useCallback(async () => {
    setRefCheck(await fetchRefCheck().catch(() => null));
  }, []);
  // 文档总数：分支下拉与「文档」区块按钮都要它，且在仓库区块里也看得见——
  // 所以单独取一次（不等文档区块挂载）。#218：只要数字，别为一个 count 拉全库。
  const loadDocCount = useCallback(async () => {
    const d = await listDocs({ limit: 1 }).catch(() => null);
    setDocCount(d && Number.isFinite(Number(d.total)) ? Number(d.total) : null);
  }, []);
  // 参考仓库体检要逐个仓库跑 git（本机 181 个约 5s）：首屏不拉，等真要看状态时再取
  const refCheckAsked = useRef(false);
  useEffect(() => { loadRepos(); loadBoards(); }, [loadRepos, loadBoards]);
  useEffect(() => { loadDocCount(); }, [loadDocCount, docTick]);
  // 文档保存 / 新建 / 删除（doc-bus 广播）后重拉仓库清单与文档总数：文档列主篇 chip、篇数即时跟上
  useEffect(() => onDocsChanged(() => { void loadRepos(); setDocTick((n) => n + 1); }), [loadRepos]);

  const reload = useMemo<ReposReload>(() => ({
    repos: loadRepos,
    boards: loadBoards,
    refCheck: loadRefCheck,
    all: async () => { await Promise.all([loadRepos(), loadBoards(), loadRefCheck()]); },
  }), [loadRepos, loadBoards, loadRefCheck]);

  // ---- 视图状态：分支 + 区块 + 检索 ----
  // branch：'main'（全部）/ 'default'（未分组）/ 组的 id。
  // #158：记住上次选的分支——重开面板不再回落 main；组已删时 branches 对齐逻辑会回落并写回。
  const [branch, setBranch] = useState<string>(() => loadBranchPref() || BRANCH_MAIN);
  /** 所有切分支都走这里：切换即持久化（#158），并让 #/repos?board=<id> 地址跟当前分支一致。 */
  const changeBranch = useCallback((id: string) => {
    setBranch(id);
    saveBranchPref(id);
    if (typeof location === 'undefined' || !/^#\/repos(\?|$)/.test(location.hash || '')) return;
    const next = id && id !== BRANCH_MAIN && id !== BRANCH_DEFAULT
      ? '#/repos?board=' + encodeURIComponent(id)
      : '#/repos';
    if (location.hash !== next) app.onNavigate?.(next);
  }, [app]);
  const [block, setBlock] = useState<BlockId>('repos');
  const [q, setQ] = useState('');

  // ---- 弹窗开关（打开即挂载对应自包含组件，关掉即卸载） ----
  const [formFor, setFormFor] = useState<string | null | undefined>(undefined); // undefined=关 | null=新建 | 仓库 id=编辑
  const [boardAdminOpen, setBoardAdminOpen] = useState(false);
  const [wsExportFor, setWsExportFor] = useState<BoardRecord | null>(null); // #212 组→VSCode 工作区
  const [refOpen, setRefOpen] = useState(false);
  const [refRepoFocus, setRefRepoFocus] = useState('');
  const [refBindOpen, setRefBindOpen] = useState<Record<string, boolean>>({});
  const [impBoardId, setImpBoardId] = useState<string | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [remoteFor, setRemoteFor] = useState<RepoRecord | null>(null);
  const [bindRepoFor, setBindRepoFor] = useState<RepoRecord | null>(null);
  /** 删除确认（仓库登记）：一次确认连带删掉名下队列与任务 */
  const repoDelete = useRepoDelete(async () => { await reload.all(); setDocTick((n) => n + 1); });

  // 从别处跳进来的定位：#/repos?board=<组id>&add=1
  useEffect(() => {
    const applyHash = () => {
      const s = location.hash.split('?')[1] || '';
      if (!s) return;
      const params = new URLSearchParams(s);
      const bid = params.get('board');
      if (!bid) return;
      changeBranch(bid);
      setBlock('repos');
      if (params.get('add')) setImpBoardId(bid);
    };
    applyHash();
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, []);

  // 看板清单（做分支下拉、绑定弹窗的勾选列表）
  const boardList = useMemo<BoardRecord[]>(() => (boards && boards.boards) || [], [boards]);

  // 派生名单（仓库 / 参考仓库 / 分支 / 两张反向索引）都在 use-repos-derive 里，这里只拿结果。
  const kw = q.trim().toLowerCase();
  // 参考仓库区块 / 检索结果 / 参考面板才用到体检状态；只触发一次，之后手动「刷新状态」再拉
  useEffect(() => {
    if (refCheckAsked.current) return;
    if (block !== 'refs' && !kw && !refOpen) return;
    refCheckAsked.current = true;
    void loadRefCheck();
  }, [block, kw, refOpen, loadRefCheck]);
  const {
    devRepos, refRepos, branchBoard, branches,
    groupRefReposByRepo, refRepoChipsByRepo, refRepoBackLinks, repoRows, refRows,
  } = useReposDerive({ repos, boardList, branch, kw, docCount });

  // 参考仓库检查结果：refId → { ok, issues }（行首状态点的数据面）
  const checkOf = useMemo<RefCheckMap>(() => {
    const m = new Map<string, RefCheckRow>();
    (refCheck?.refRepos || []).forEach((x) => m.set(x.id, x));
    return m;
  }, [refCheck]);

  // 成员管理弹窗的目标看板
  const impBoard = useMemo<BoardRecord | null>(
    () => boardList.find((b) => b.id === impBoardId) || null,
    [boardList, impBoardId]
  );

  // 参考面板里的「自」勋章点过来 → 打开面板并滚到那一行（等面板挂载一帧再找）
  useEffect(() => {
    if (!refOpen || !refRepoFocus) return undefined;
    let el: HTMLElement | null = null;
    let timer = 0;
    const raf = requestAnimationFrame(() => {
      el = document.getElementById('rp-refrepo-row-' + refRepoFocus);
      if (!el) return;
      el.scrollIntoView({ block: 'center' });
      el.classList.add('rp-row-flash');
      timer = window.setTimeout(() => el?.classList.remove('rp-row-flash'), 1600);
    });
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      if (el) el.classList.remove('rp-row-flash');
    };
  }, [refOpen, refRepoFocus]);

  // ---- 跨区块共享动作 ----

  // #199：刷新队列——补齐仓库/组缺的队列 topic（幂等只补不删）。
  // 登记仓库 / 建组 / 成员编排后后端已自动刷新；这个按钮兜历史数据与失败缺口。
  const syncQueuesNow = () => guard(async () => {
    const d = await syncQueues();
    const n = (Number(d.repos) || 0) + (Number(d.groups) || 0);
    toast(n > 0 ? `队列已同步：新补仓库队列 ${d.repos} 条、组队列 ${d.groups} 条` : '队列已同步：没有缺的');
    await reload.all();
  });

  const syncOne = (r: RepoRecord) => guard(async () => {
    const d = await refSync({ id: repoIdOf(r) });
    toast(d.status === 'updated' ? `已更新: ${d.name}` : d.status === 'upToDate' ? `${d.name} 已是最新` : `${d.name}: ${d.status} ${d.output || ''}`);
  });

  // 从某个组摘除这条参考绑定（只摘组级，不动仓库级）
  const unbindOne = (ref: RepoRecord, groupId: string) => guard(async () => {
    await bindRef({ id: ref.key, board: [groupId], remove: true });
    await Promise.all([loadRepos(), loadBoards(), loadRefCheck()]);
  });

  // 从某个开发仓库摘除这条参考绑定（只摘仓库级，不影响组级）
  const unbindRepo = (ref: RepoRecord, repoKey: string) => guard(async () => {
    await bindRef({ id: ref.key, repo: [repoKey], remove: true });
    await Promise.all([loadRepos(), loadBoards(), loadRefCheck()]);
  });

  // 开发仓库从当前分支摘除（只摘这一支的归属，仓库本体与其它分支不动）。
  // 走 board.assign 的 remove —— bindRef 只对参考仓库有意义，dev 仓库会被服务端挡回。
  const unbindBoardOfRepo = (r: RepoRecord, groupId: string) => guard(async () => {
    await assignBoard({ id: r.id, board: groupId, remove: true });
    await Promise.all([loadRepos(), loadBoards()]);
  });

  // 参考仓库的**文档**：和开发仓库完全同构——右侧栏开「<名字> · 文档列表」
  const openRepoDocs = (r: RepoRecord) => {
    const m = app.model;
    if (!m) {
      toast('工作区不可用，无法打开文档列表');
      return;
    }
    openPanel(m, {
      component: 'refs',
      name: '文档列表',
      config: { repoKey: r.key || '', repoName: r.name || '', scope: 'repo' },
      location: 'right',
    });
  };

  /** 打开某个组的文档列表（右侧栏）——组分支里「文档」这一块的唯一出口 */
  const openBoardDoc = (b: BoardRecord, silent = false) => {
    const m = app.model;
    if (!m) {
      toast('工作区不可用，无法打开文档列表');
      return;
    }
    openPanel(m, {
      component: 'refs',
      name: '文档列表',
      config: { boardKey: b.key || b.id || '', boardName: b.name || '', scope: 'all' },
      location: 'right',
    });
    if (!silent) toast(`「${b.name}」的文档在右侧「文档列表」里`);
  };

  const rowAct = (act: string, r: RepoRecord) => guard(async () => {
    if (act === 'open') await openRepo({ id: repoIdOf(r) });
    // 参考仓库的「编辑」也走同一张表单（表单支持 type=ref）
    else if (act === 'edit') setFormFor(repoIdOf(r));
    else if (act === 'del') {
      // 一次确认连带删（#215）：确认与级联由 useRepoDelete 统一处理。
      // 自动登记的仓库行主键可能为空，统一用 repoIdOf 归一再交给弹窗（#299）
      repoDelete.openRepo({ ...r, id: repoIdOf(r) });
    }
  });

  /** 快速新建分组（#145）：不用跑去「分组管理」弹窗，选择器底部直接建一个并切过去。 */
  const createGroup = () => guard(async () => {
    const name = await dialog({
      title: '新建分组',
      input: true,
      placeholder: '分组名（例如 远程控制）',
    });
    const nm = String(name || '').trim();
    if (!nm) return;
    const res = await createBoard({ name: nm });
    await loadBoards();
    if (res && res.id) { changeBranch(res.id); setBlock('repos'); setQ(''); }
    toast(`已建分组「${nm}」——把仓库加进来就是这一组的成员`);
  });

  /** 文档归属徽章点击 = 跳到宿主：组 → 切到那个分支；仓库 → 切到它所在的分支并定位那行 */
  const goHost = (kind: 'repo' | 'group', target: string) => {
    if (kind === 'group') {
      const b = boardList.find((x) => x.key === target || x.id === target);
      if (!b) { toast('这个组已经不存在了'); return; }
      changeBranch(b.id);
      setBlock('repos');
      setQ('');
      return;
    }
    const row = devRepos.find((r) => r.key === target) || refRepos.find((r) => r.key === target);
    if (!row) { toast('这个仓库已经不在登记里了'); return; }
    const inBranch = branchBoard ? (branchBoard.repos || []).some((m) => m.key === target) : true;
    if (!inBranch) {
      const first = (row.boards || [])[0];
      changeBranch(first ? first.id : BRANCH_MAIN);
    }
    setBlock(row.type === 'ref' ? 'refs' : 'repos');
    setQ('');
    // 表格看到 focusRepo 会先翻到它所在页，再滚动 + 闪一下（分页后行可能不在第 1 页）
    setFocusRepo(target);
  };

  const rowActs: RepoActs = {
    open: (r) => rowAct('open', r),
    edit: (r) => setFormFor(repoIdOf(r)),
    del: (r) => rowAct('del', r),
    remote: (r) => {
      if (!r.key) {
        toast('这个仓库还没有 key —— 先 nx-kv repo key set <id> <key>');
        return;
      }
      setRemoteFor(r);
    },
    docs: (r) => openRepoDocs(r),
    filter: (id) => changeBranch(id),
    gotoRefRepo: (key) => { setRefRepoFocus(key); setRefOpen(true); },
    bind: (r) => setBindRepoFor(r),
    unbindBoard: unbindBoardOfRepo,
    detail: (r) => app.onNavigate?.('#/repo/' + encodeURIComponent(r.key || r.id)),
  };

  // ---- 区块按钮（组分支没有文档区块：改成右侧一个「文档 N →」按钮） ----
  const tabs: BlockTab[] = [
    { id: 'repos', label: '仓库', count: repoRows.length, icon: <IconRepo size={14} />, tip: '开发仓库（本机 git 目录）' },
    { id: 'refs', label: '参考仓库', count: refRows.length, icon: <IconRefRepo size={14} /> },
  ];
  if (branch === BRANCH_MAIN) {
    tabs.push({
      id: 'docs',
      label: '文档',
      count: docCount === null ? 0 : docCount,
      icon: <IconDocs size={14} />,
      tip: '全部文档（含未归属）',
    });
  }

  // 切到组 / default 分支时，文档区块不存在 → 落回「仓库」区块
  const currentBlock: BlockId = branch !== BRANCH_MAIN && block === 'docs' ? 'repos' : block;

  if (boards === null) {
    return (
      <div className="rp-page rp-v2">
        <RouteBreadcrumb />
        <div className="muted" style={{ padding: 20 }}>读取中…</div>
        {dialogNode}
      </div>
    );
  }

  return (
    <div className="rp-page rp-v2">
      {/* 头部：标题 + 分组选择器 + 工具动作条。
          分组选择器摆在标题右侧（不是筛选条里）——它是「我在看哪一组」这个全局维度。 */}
      <div className="page-head rp-head">
        <div className="title-block">
          <h2>仓库管理</h2>
          <BranchPicker branches={branches} value={branch}
            onChange={(id) => { changeBranch(id); setQ(''); }}
            onCreate={createGroup} />
        </div>
        <div className="acts">
          <ToolActsBar
            kind="repos"
            titles={{
              more: '管理：分组管理 / 参考仓库管理 / 导入导出',
              add: '登记本机开发仓库',
              queues: '补齐仓库/组缺失的队列 topic',
              boards: '分组管理：建组 / 成员 / 组介绍文档',
              refs: '参考仓库面板',
              transfer: '布局导入导出',
            }}
            actions={{
              add: () => setFormFor(null),
              queues: () => syncQueuesNow(),
              boards: () => setBoardAdminOpen(true),
              refs: () => setRefOpen(true),
              transfer: () => setTransferOpen(true),
            }}
          />
        </div>
      </div>

      {/* 分组信息条：当前分组 + 主操作；组里额外给「文档在右侧」的出口 */}
      <div className={'rp-branchbar' + (branchBoard ? ' is-group' : '')}>
        <span className="rp-branchbar-ico">
          {branchBoard ? <IconBranch size={14} /> : <IconRepo size={14} />}
        </span>
        <span className="rp-branchbar-name">{branchBoard ? branchBoard.name : branch === BRANCH_DEFAULT ? 'default' : 'main'}</span>
        {/* 右侧：一个主操作（+ 分组专属「本组 ▾」）+「刷新状态」（#150：其余项已收敛到头部「管理 ▾」）。
            计数不在这里重复——区块按钮上已经各报一次，两边都写会让人以为数字不一致。 */}
        <RpSearch value={q} onChange={setQ} count={kw ? repoRows.length + refRows.length + docShown : undefined} />
        <span className="rp-branchbar-acts">
          {branchBoard ? (
            <>
              <button type="button" className="rp-branchbar-btn accent"
                onClick={() => openBoardDoc(branchBoard)}>
                <IconDoc size={13} /> 文档 {Number(branchBoard.docCount) || 0} →
              </button>
              <RowMenu
                label="本组"
                title={`当前分组「${branchBoard.name}」的操作`}
                heading={`当前分组 · ${branchBoard.name}`}
                items={[ // #150：只留分组专属动作；分组管理由头部「管理 ▾」承担
                  { label: '添加成员', icon: <IconUsers size={13} />, hint: '往这个分组里加仓库', onPick: () => setImpBoardId(branchBoard.id) },
                  { label: '导出 VSCode 工作区…', icon: <IconOpen size={13} />, hint: '把本组成员（可选含参考仓库）导出成 .code-workspace 下载', onPick: () => setWsExportFor(branchBoard) },
                  { label: '刷新状态', icon: <IconSync size={13} />, hint: '重新检查参考仓库', onPick: () => { loadRefCheck(); toast('已刷新检查结果'); } },
                ]} />
            </>
          ) : (
            <>
              <button type="button" className="rp-branchbar-btn" title="重新检查参考仓库的状态"
                onClick={() => { loadRefCheck(); toast('已刷新检查结果'); }}>
                <IconSync size={13} /> 刷新状态
              </button>
            </>
          )}
        </span>
      </div>

      {kw ? null : <BlockTabs tabs={tabs} value={currentBlock} onChange={(id) => setBlock(id as BlockId)} />}

      {/* 待初始化占位：只在具体分组里出现（导入布局带进来的空位） */}
      {branchBoard ? (
        <PendingSection
          boards={{ boards: [branchBoard], unassigned: [] }}
          devRepos={devRepos}
          refRepos={refRepos}
          reload={reload}
        />
      ) : null}

      {kw ? (
        // #146：有关键词 = 全局检索结果，三块同屏分段（组件在 search-results.tsx）
        <SearchResults
          kw={kw}
          q={q}
          repoRows={repoRows}
          refRows={refRows}
          docShown={docShown}
          mode={branchBoard ? 'group' : branch === BRANCH_DEFAULT ? 'default' : 'main'}
          branchBoard={branchBoard}
          boardList={boardList}
          repos={repos}
          devRepos={devRepos}
          refRepoChipsByRepo={refRepoChipsByRepo}
          refRepoBackLinks={refRepoBackLinks}
          checkOf={checkOf}
          docTick={docTick}
          acts={rowActs}
          onClear={() => setQ('')}
          onDocShown={setDocShown}
          onDocCount={setDocCount}
          onSync={syncOne}
          onOpenDocs={openRepoDocs}
          onBindRef={(r) => { setRefRepoFocus(r.key); setRefOpen(true); }}
          onUnbindGroup={unbindOne}
          onUnbindRepo={unbindRepo}
          onGoBind={(kind, target) => goHost(kind === 'board' ? 'group' : 'repo', target)}
          onManageRefs={() => setRefOpen(true)}
          onAddMember={setImpBoardId}
          onGoHost={goHost}
        />
      ) : currentBlock === 'docs' ? (
        <DocBlock
          repos={repos}
          boardList={boardList}
          q={q}
          tick={docTick}
          onGoHost={goHost}
          onCount={setDocCount}
        />
      ) : currentBlock === 'refs' ? (
        <RefBlock
          rows={refRows}
          mode={branchBoard ? 'group' : branch === BRANCH_DEFAULT ? 'default' : 'main'}
          group={branchBoard}
          boardList={boardList}
          refRepoBackLinks={refRepoBackLinks}
          checkOf={checkOf}
          acts={rowActs}
          onSync={syncOne}
          onDocs={(r) => openRepoDocs(r)}
          onBind={(r) => { setRefRepoFocus(r.key); setRefOpen(true); }}
          onUnbindGroup={unbindOne}
          onUnbindRepo={unbindRepo}
          onGoBind={(kind, target) => goHost(kind === 'board' ? 'group' : 'repo', target)}
          onManage={() => setRefOpen(true)}
          focusKey={focusRepo}
        />
      ) : (
        <RepoTable
          shown={repoRows}
          devRepos={devRepos}
          mode={branchBoard ? 'group' : branch === BRANCH_DEFAULT ? 'default' : 'main'}
          filterBoard={branchBoard}
          refRepoChipsByRepo={refRepoChipsByRepo}
          acts={rowActs}
          onAddMember={setImpBoardId}
          focusKey={focusRepo}
        />
      )}

      {refOpen ? (
        <RefPanel
          refRepos={refRepos}
          devRepos={devRepos}
          boardList={boardList}
          checkOf={checkOf}
          refRepoBackLinks={refRepoBackLinks}
          refBindOpen={refBindOpen}
          onRefBindOpen={setRefBindOpen}
          onClose={() => setRefOpen(false)}
          onSyncOne={syncOne}
          onUnbind={unbindOne}
          onUnbindRepo={unbindRepo}
          onGoBind={(kind, target) => { setRefOpen(false); setTimeout(() => goHost(kind === 'board' ? 'group' : 'repo', target), 60); }}
          onDocs={(r) => openRepoDocs(r)}
          onRowAct={rowAct}
          reload={reload}
        />
      ) : null}

      {wsExportFor ? <WorkspaceExportModal board={wsExportFor} onClose={() => setWsExportFor(null)} /> : null}
      {boardAdminOpen ? (
        <BoardAdminModal
          boardList={boardList}
          unassigned={boards.unassigned}
          onClose={() => setBoardAdminOpen(false)}
          onFilter={(id) => { changeBranch(id); setBlock('repos'); }}
          onMembers={setImpBoardId}
          onOpenDoc={openBoardDoc}
          reload={reload}
        />
      ) : null}

      {formFor !== undefined ? (
        <RepoFormModal
          editing={formFor}
          repos={repos}
          onClose={() => setFormFor(undefined)}
          onSaved={reload.all}
        />
      ) : null}

      {impBoard ? (
        <MemberPicker
          board={impBoard}
          boards={boardList as unknown as never[]}
          repos={repos as unknown as never[]}
          onClose={() => setImpBoardId(null)}
          onChanged={async () => { await Promise.all([loadRepos(), loadBoards()]); }}
        />
      ) : null}

      {bindRepoFor ? (
        <BindRepoModal
          repo={bindRepoFor}
          refRepos={refRepos}
          currentRefs={refRepoChipsByRepo.get(bindRepoFor.key) || []}
          sharedRefs={groupRefReposByRepo.get(bindRepoFor.key) || []}
          onClose={() => setBindRepoFor(null)}
          onSaved={() => { reload.all(); setDocTick((n) => n + 1); }}
        />
      ) : null}

      {transferOpen ? (
        <TransferPanel
          onClose={() => setTransferOpen(false)}
          onChanged={reload.all}
          repos={repos}
          boards={boardList}
        />
      ) : null}

      {repoDelete.node}

      {remoteFor ? (
        <RemoteModal
          repo={remoteFor}
          onClose={() => setRemoteFor(null)}
          onSaved={async () => { await Promise.all([loadRepos(), loadRefCheck()]); }}
        />
      ) : null}

      {dialogNode}
    </div>
  );
}
