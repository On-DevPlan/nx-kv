// 开发仓库主表：一行一个开发仓库（RepoRow）+ 行内小组件。
//
// **文档列是这行的核心内容**：「查看详情」入口在右侧栏开文档列表——完整文档集
// （主篇 + 补充 + reference + 组内描述）就地看、就地编辑；行内不再铺 chip 外显。
// 所属分组 chips 点一下 = 筛到那个组（再点取消）；归属的增删走「成员管理」弹窗。
// 主表只放开发仓库（type=dev）——参考仓库有自己的大面板，两份名单不混。
// 「参考仓库」列只在全局（本地命名空间）视图出现，且**只显示这一行仓库自己直接
// 绑定的参考仓库**（仓库级 ext_linked）；组筛选视图里这一列整列隐藏。
import { useEffect, useState } from 'react';
import { Copyable } from '../../components/ui.jsx';
import { Button } from '../../components/button/index.jsx';
import { BindTags, type BindTagItem } from '../../components/bindings/bind-tags.js';
import ToolActsBar from '../../components/tool-acts/bar.jsx';
import Pager, { usePager } from '../../components/pager.jsx';
import type { RepoRow, BoardRow } from '../../types.js';
import { IconChevron, IconEdit, IconOpen, IconTrash, IconUnlink } from './icons.jsx';
import { scrollPageTo } from './scroll-row.js';

/** #219：仓库表一页多少个（行里有文档 chips / 参考 chips，整页只挂这么多行） */
const REPO_PAGE = 12;

// ─── repos 域的共享形状 ───────────────────────────────────────────────
//
// 放在本文件（而不是 index）是因为它是**最底层**的一块：index 与 ref-panel 都
// import 它，它自己不 import 任何兄弟文件——类型从叶子往上传，就不会出现环。
// 这些字段是 /api/repos、/api/boards 的真实负载（外部数据边界），只在调用处
// 显式声明一次，多声明一个字段不等于抄 schema。

/** 一篇文档的摘要（主篇 / 补充篇 / 组内描述）；exists=false 表示还没有正文。 */
export interface DocBrief {
  title?: string;
  desc?: string;
  summary?: string;
  tag?: string;
  /** 面板导航地址 ref:<refId> */
  docId?: string;
  refId?: string;
  exists?: boolean;
}

/** 仓库的描述文档集（descDocs）：主篇 + 补充篇。 */
export interface RepoDocs {
  main?: DocBrief;
  links?: DocBrief[];
}

/** 仓库行上的分组引用（chip）：id = 看板 id；noteDocId 是组内描述文档的 docId。 */
export interface RepoBoardRef {
  id: string;
  key?: string;
  name: string;
  noteDocId?: string;
}

/** 仓库的绑定关系（linked）：kind='ref' 时 id = 参考仓库 key。 */
export interface RepoLink {
  id: string;
  kind?: string;
}

/** 持续 get（waitgoal）配置：行名绿点与菜单态都读它。 */
export interface RepoGetLoop {
  enabled?: boolean;
  waitMinutes?: number;
}

/** /api/repos 的一行：共享 RepoRow（key/name 是身份），其余字段按需读。 */
export interface RepoRecord extends RepoRow {
  id: string;
  path?: string;
  desc?: string;
  remote?: string;
  icon?: string;
  keyCustom?: boolean;
  descDocs?: RepoDocs;
  boards?: RepoBoardRef[];
  linked?: RepoLink[];
  getLoop?: RepoGetLoop;
  /** 名下队列数（删除确认框的计数来源） */
  queueCount?: number;
  /** 这些队列里的任务数 */
  taskCount?: number;
}

/** 看板成员（board.repos[]）：key = 仓库 key；present=false 是待初始化占位。 */
export interface BoardMember {
  key: string;
  id?: string;
  name?: string;
  path?: string;
  remote?: string;
  desc?: string;
  /** 组内描述文档（ref:<refId>）；没有绑定为空串 */
  noteDocId?: string;
  present?: boolean;
}

/** 看板上的参考绑定（board.refs[]）：id = 参考仓库 key。 */
export interface BoardRefLink {
  id: string;
}

/** /api/boards 的一行（看板 / 项目组）。 */
export interface BoardRecord extends BoardRow {
  desc?: string;
  /** 组介绍主篇（ref:<refId>）；没有绑定为空串 */
  docId?: string;
  /** 组文档总篇数 */
  docCount?: number;
  repos?: BoardMember[];
  refs?: BoardRefLink[];
  /** 按该组上下文运行的队列数（删除确认框的计数来源） */
  queueCount?: number;
  /** 这些队列里的任务数 */
  taskCount?: number;
}

/** /api/boards 的出站形状。 */
export interface BoardsPayload {
  boards?: BoardRecord[];
  unassigned?: BoardMember[];
}

/** /api/repos/ref/check 的一行（状态徽标的数据面）。 */
export interface RefCheckRow {
  id: string;
  ok?: boolean;
  issues?: string[];
}

/** /api/repos/ref/check → refId 的索引。 */
export type RefCheckMap = Map<string, RefCheckRow>;

/** 组级参考 chip（组共享，group 记第一个来源组）。 */
export interface GroupRefChip {
  key: string;
  id: string;
  name: string;
  remote: string;
  group: { id: string; key: string; name: string };
  alsoIn?: string[];
}

/** 主表「参考仓库」列的一枚 chip：本仓库直接绑定的参考仓库。 */
export interface RepoChip {
  key: string;
  name: string;
}

/** 仓库级反查：参考仓库 key → 直接绑在它身上的开发仓库。 */
export interface RefBackLink {
  repo: RepoRecord;
}

/** 各区块共享的刷新入口（index 组装，子组件按动作语义各取所需）。 */
export interface ReposReload {
  repos: () => void | Promise<void>;
  boards: () => void | Promise<void>;
  refCheck: () => void | Promise<void>;
  all: () => Promise<void>;
}

/**
 * 一行的**请求身份**：id 优先、key 兜底（key 是仓库身份，必定非空）。
 *
 * 自动登记行可能没有本机主键（r_xxx）：若仍拼 `r.id`，请求路径会退化成
 * `/api/repos/`（空段）→ 路由匹配不上，行永远删不掉（#299）。
 * 编码只由 api 层做（page/repos/api.ts 各自 encodeURIComponent 一次）。
 */
export function repoIdOf(r: { id?: string; key?: string }): string {
  return r.id || r.key || '';
}

/** 主表行的动作集（index 组装）。 */
export interface RepoActs {
  open: (r: RepoRecord) => void;
  edit: (r: RepoRecord) => void;
  del: (r: RepoRecord) => void;
  remote: (r: RepoRecord) => void;
  docs: (r: RepoRecord) => void;
  filter: (id: string) => void;
  gotoRefRepo: (key: string) => void;
  bind: (r: RepoRecord) => void;
  /** 组分组专用：只从这个分组摘除（不影响仓库本体与其它分组） */
  unbindBoard?: (r: RepoRecord, groupId: string) => void;
}

/** 待初始化占位：组成员 + 所属组 + 自动匹配到的本机仓库。 */
export interface PendingItem extends BoardMember {
  board: string;
  boardId: string;
  match: RepoRecord | null;
}

// 路径照搬目录看板的「可扫标签」画法：祖先目录变暗、末段略重，点击复制全文。
// 纯灰一长串（旧画法）里，人眼要逐字符对比才能找到目录名。
function RepoPath({ path }: { path?: string }) {
  const s = String(path || '');
  const cut = s.replace(/\\/g, '/').lastIndexOf('/');
  if (cut < 0) return <Copyable text={s} title={undefined}>{s}</Copyable>;
  return (
    <Copyable text={s} title="点击复制完整路径">
      <span className="anc">{s.slice(0, cut)}</span>
      {s.slice(cut)}
    </Copyable>
  );
}

// 文档列入口（查看详情）：**归属 tag 单行**（主篇 + 补充篇）+ 篇数，点击在右侧栏
// 打开完整文档列表（主篇 / 补充 / reference / 组内）+ 管理动作（标签 / 摘除 / 补充）。
// #165：名字用**文档标题**（正文首个 # 行），摘要（desc）只在没有标题时兜底——
// summary 优先会让用户改了标题这行字仍不变，被当成「标题无法修改」。
// #184 单行钳制：tag 多了不再换行把行撑高——放不下的收进「+N」，点 +N 同进详情；
// 名字超宽省略号，悬停看全名。未写的主篇显示「＋ 写项目介绍」虚态，点开同样进弹窗创建。
// 参考仓库面板的名单元格也复用它，所以具名导出。
export function DocsEntry({ docs, onOpen }: { docs?: RepoDocs | null; onOpen: () => void }) {
  const main = docs && docs.main;
  const links = (docs && docs.links) || [];
  const total = (main ? 1 : 0) + links.length;
  const tip = main && main.exists
    ? [main.title, main.summary && `摘要：${main.summary}`].filter(Boolean).join('\n')
    : '查看完整文档列表（主篇 / 补充 / reference / 组内），可就地编辑';
  const labelOf = (d: DocBrief, i: number) => d.title || d.desc || `第 ${i + 1} 篇`;
  const items: BindTagItem[] = [];
  if (main && main.exists) {
    items.push({ id: 'main', label: labelOf(main, 0), kind: 'repo', main: true, title: main.title || main.summary || '' });
  }
  links.forEach((l, i) => {
    items.push({
      id: (l.docId || l.refId || 'link') + ':' + i,
      label: labelOf(l, i),
      kind: 'repo',
      title: String(l.title || l.desc || ''),
    });
  });
  return (
    <div
      className="rp-docs-entry"
      role="button"
      tabIndex={0}
      title={tip}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onOpen(); }}
    >
      {items.length ? (
        <BindTags items={items} onMore={onOpen} />
      ) : (
        <span className="rp-docs-entry-main ghost">＋ 写项目介绍</span>
      )}
      <span className="rp-docs-entry-n">
        {total > 0 ? `${total} 篇 · 查看详情` : '查看详情'}
        {/* 右向箭头（#336）：读出「点开有下一层」，不是行内说明文字 */}
        <span className="rp-docs-entry-arrow"><IconChevron size={11} /></span>
      </span>
    </div>
  );
}

// 仓库自己直接绑定的参考仓库：超过 4 个折叠成 +N，避免一行铺十几个 chip 把表格撑爆。
// 点击 = 跳到这个参考仓库（打开参考面板并定位到那一行）。
function RefRepoChips({ chips, acts }: { chips: RepoChip[]; acts: RepoActs }) {
  const LIMIT = 4;
  const [open, setOpen] = useState(false);
  const shown = open ? chips : chips.slice(0, LIMIT);
  return (
    <>
      {shown.map((c) => (
        <span key={c.key} className="rp-link-chip rp-link-chip-repo">
          <button
            className="rp-link-chip-main"
            title={['本仓库直接绑定的参考仓库', '点击跳到这个参考仓库'].join('\n')}
            onClick={() => acts.gotoRefRepo(c.key)}
          >
            <b>自</b>
            <span className="rp-link-chip-name">{c.name}</span>
          </button>
        </span>
      ))}
      {chips.length > LIMIT ? (
        <button
          className={'rp-bind-more' + (open ? ' open' : '')}
          aria-expanded={open}
          title={open ? '收起本行参考仓库' : '展开本行全部参考仓库'}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '收起' : `+${chips.length - LIMIT}`}
          <span className="rp-bind-caret"><IconChevron size={10} /></span>
        </button>
      ) : null}
    </>
  );
}

// 仓库行（#143）：一个仓库一行。
// 列随分组形态变化——`main` / `default` 显示**这一行自己直接绑定**的参考仓库，
// 具体分组不显示（组内参考仓库共享，统一在「参考仓库」区块里看）。
// **没有「分组」列**：组已经是「分支」这个全局维度，再摆一列只是重复当前上下文。
function RepoRow({ r, mode, filterBoard, refRepoChipsByRepo, acts }: {
  r: RepoRecord;
  mode: 'main' | 'group' | 'default';
  filterBoard: BoardRecord | null;
  refRepoChipsByRepo: Map<string, RepoChip[]>;
  acts: RepoActs;
}) {
  const chips = refRepoChipsByRepo.get(r.key) || [];
  return (
    <tr id={'rp-row-' + r.key}>
      <td className="rp-name">
        <strong>
          {r.icon ? <span className="rp-icon" aria-hidden>{r.icon}</span> : null}
          {r.name}
          </strong>
        <span className="mono rp-name-path"><RepoPath path={r.path} /></span>
      </td>
      {/* 文档列 = 这个仓库全部文档的入口：查看详情 → 右侧栏文档列表 */}
      <td className="rp-cell-docs">
        <DocsEntry docs={r.descDocs} onOpen={() => acts.docs(r)} />
      </td>
      {/* #162 所在组列只在 main / default 出现：本仓库属于哪些组；chip 点击跳到该组分支 */}
      {mode === 'group' ? null : (
        <td className="rp-boards">
          {(r.boards || []).length ? (
            (r.boards || []).map((b) => (
              <button
                key={b.id}
                type="button"
                className="rp-board-chip"
                title={`跳到分组「${b.name}」`}
                onClick={() => acts.filter?.(b.id)}
              >
                {b.name}
              </button>
            ))
          ) : (
            <span className="muted rp-refs-none">—</span>
          )}
        </td>
      )}
      {/* 参考仓库列只在 main / default 出现：只放本仓库自己直接绑定的参考仓库 */}
      {mode === 'group' ? null : (
        <td className="rp-refs">
          {chips.length
            ? <RefRepoChips chips={chips} acts={acts} />
            : <span className="muted rp-refs-none">—</span>}
          <Button small className="rp-ref-bind" title="管理这个仓库绑定的参考仓库" onClick={() => acts.bind(r)}>绑定</Button>
        </td>
      )}
      <td className={'rp-acts' + (mode === 'group' ? ' rp-acts-wrap' : '')}>
        {/* #148：行内动作编排化（kind=repos-row，同一套工具区组件）。
            分组视图多一枚「移出本组」——只摘这一组的归属，仓库本体与其它分组不受影响。 */}
        <ToolActsBar
          kind="repos-row"
          renderers={{
            edit: () => <Button small onClick={() => acts.edit(r)}><span className="rp-btn-ico"><IconEdit size={12} /></span>编辑</Button>,
            open: () => <Button small title="在文件管理器中打开" onClick={() => acts.open(r)}><span className="rp-btn-ico"><IconOpen size={12} /></span>打开</Button>,
            del: () => <Button small danger onClick={() => acts.del(r)}><span className="rp-btn-ico"><IconTrash size={12} /></span>删除</Button>,
            remote: () => <Button small onClick={() => acts.remote(r)}>对齐 remote</Button>,
          }}
          actions={{
            edit: () => acts.edit(r),
            open: () => acts.open(r),
            del: () => acts.del(r),
            remote: () => acts.remote(r),
          }}
          titles={{
            remote: 'key 与远程 git 地址对齐',
            del: '删除仓库登记（磁盘文件不受影响）',
          }}
        />
        {mode === 'group' && filterBoard ? (
          <Button small danger title="只从这个分组摘除（不影响仓库本体与其它分组）"
            onClick={() => acts.unbindBoard?.(r, filterBoard.id)}>
            <span className="rp-btn-ico"><IconUnlink size={12} /></span>移出本组
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

export default function RepoTable({ shown, devRepos, mode, filterBoard, refRepoChipsByRepo, acts, onAddMember, focusKey }: {
  shown: RepoRecord[];
  devRepos: RepoRecord[];
  mode: 'main' | 'group' | 'default';
  filterBoard: BoardRecord | null;
  refRepoChipsByRepo: Map<string, RepoChip[]>;
  acts: RepoActs;
  onAddMember: (boardId: string) => void;
  /** 从文档徽标 / 参考仓库跳过来时要定位的行（可能不在当前页） */
  focusKey?: string;
}) {
  const isGroup = mode === 'group';
  const pager = usePager(shown, REPO_PAGE);

  // 目标行在别的页 → 先把表格翻过去；只在 focusKey 变化时做一次，用户手动翻页不再拽回。
  useEffect(() => {
    if (!focusKey) return;
    const i = shown.findIndex((r) => r.key === focusKey || r.id === focusKey);
    if (i < 0) return;
    pager.setPage(Math.floor(i / REPO_PAGE));
  }, [focusKey, shown, pager.setPage]);

  // 页码落定后再滚动 + 高亮：此时目标行一定已经挂上，跨页跳转不靠猜时间。
  useEffect(() => {
    if (!focusKey) return;
    const el = document.getElementById('rp-row-' + focusKey);
    if (!el) return;
    scrollPageTo(el, 'center');
    el.classList.add('rp-row-flash');
    const t = window.setTimeout(() => el.classList.remove('rp-row-flash'), 1400);
    return () => { window.clearTimeout(t); el.classList.remove('rp-row-flash'); };
  }, [focusKey, pager.page]);

  return (
    <div className="rp-table-wrap" id="rp-repos">
      <table className={'rp-table' + (isGroup ? ' rp-table-group' : '')}>
        <thead>
          {/* 列宽之和 ≤ 100%（操作列 352px @min-width 1060 约占 33%）：
              之前百分比加起来 82%，px 列被挤压，「更多」折到第二行（#336）。 */}
          <tr>
            <th scope="col" style={{ width: '19%' }}>仓库</th>
            <th scope="col" style={{ width: '20%' }}>
              文档
              <span className="rp-th-hint">主篇标题 · 查看详情打开完整文档列表</span>
            </th>
            {isGroup ? null : <th scope="col" style={{ width: '13%' }}>所在组</th>}
            {isGroup ? null : <th scope="col" style={{ width: '14%' }}>参考仓库</th>}
            <th scope="col" style={{ width: '352px' }}>操作</th>
          </tr>
        </thead>
        <tbody>
          {pager.items.map((r) => (
            <RepoRow
              key={r.key || r.id}
              r={r}
              mode={mode}
              filterBoard={filterBoard}
              refRepoChipsByRepo={refRepoChipsByRepo}
              acts={acts}
            />
          ))}
          {!shown.length ? (
            <tr>
              <td colSpan={isGroup ? 3 : 5} className="muted rp-empty">
                {isGroup ? (
                  <>
                    这个分组里还没有仓库{' '}
                    {filterBoard ? <Button small onClick={() => onAddMember(filterBoard.id)}>添加成员</Button> : null}
                  </>
                ) : mode === 'default' ? (
                  '没有未归组的仓库 —— 所有仓库都至少在一个分组里。'
                ) : devRepos.length ? (
                  '没有匹配的仓库：换个关键字，或切换分组看看。'
                ) : (
                  '还没有登记开发仓库 —— 点右上「登记仓库」加一条。'
                )}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
      {shown.length ? (
        <div className="rp-table-foot">
          <Pager page={pager.page} pageCount={pager.pageCount} total={pager.total}
            unit="个仓库" onPage={pager.setPage} />
        </div>
      ) : null}
    </div>
  );
}
