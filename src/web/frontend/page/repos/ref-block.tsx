// 参考仓库区块（#143）：与开发仓库同构的一张表（同样的表头 / 行高 / 搜索），不再藏在弹窗面板里；
// 面板仍保留——克隆 / 存储根 / 批量检查这类管理动作不适合塞进一行。
// 两个视角：
//   · main / default：全部参考仓库，绑定对象一列并列显示「组级」与「仓库级」（互不折算）
//   · 分组视图：只有这一组绑的参考仓库，第三列换成这一支的组内描述
import { useEffect, useState } from 'react';
import { Copyable } from '../../components/ui.jsx';
import { Button } from '../../components/button/index.jsx';
import ToolActsBar from '../../components/tool-acts/bar.jsx';
import Pager, { usePager } from '../../components/pager.jsx';
import { DocsEntry } from './repo-table.js';
import type { BoardRecord, RefBackLink, RefCheckMap, RepoActs, RepoRecord } from './repo-table.js';
import { IconEdit, IconOpen, IconSync, IconTrash } from './icons.jsx';
import { scrollPageTo } from './scroll-row.js';

/** #219：参考仓库表一页多少个（每行都带工具区与绑定 chips，别一次全挂上） */
const REF_PAGE = 20;

export default function RefBlock({ rows, mode, group, boardList, refRepoBackLinks, checkOf, acts, onSync, onDocs, onBind, onUnbindGroup, onUnbindRepo, onGoBind, onManage, focusKey }: {
  rows: RepoRecord[];
  mode: 'main' | 'group' | 'default';
  /** 分组视图：当前分组（组）本身 */
  group?: BoardRecord | null;
  boardList: BoardRecord[];
  refRepoBackLinks: Map<string, RefBackLink[]>;
  checkOf: RefCheckMap;
  /** 行内动作（编辑/打开/删除与开发仓库行同一套，#216） */
  acts: RepoActs;
  onSync: (r: RepoRecord) => void;
  onDocs: (r: RepoRecord) => void;
  onBind: (r: RepoRecord) => void;
  onUnbindGroup: (r: RepoRecord, groupId: string) => void;
  onUnbindRepo: (r: RepoRecord, repoKey: string) => void;
  onGoBind: (kind: string, target: string) => void;
  /** 打开参考仓库管理面板（克隆 / 存储根 / 批量检查） */
  onManage: () => void;
  /** 从文档徽标 / 仓库行跳过来时要定位的行（可能不在当前页） */
  focusKey?: string;
}) {
  const isGroup = mode === 'group';
  const [expand, setExpand] = useState<Record<string, boolean>>({});
  const pager = usePager(rows, REF_PAGE);

  // 目标行在别的页 → 先翻页；只在 focusKey 变化时做一次，用户手动翻页不再拽回。
  useEffect(() => {
    if (!focusKey) return;
    const i = rows.findIndex((r) => r.key === focusKey || r.id === focusKey);
    if (i < 0) return;
    pager.setPage(Math.floor(i / REF_PAGE));
  }, [focusKey, rows, pager.setPage]);

  // 页码落定后再滚动 + 高亮（目标行可能刚被翻到这一页）。
  useEffect(() => {
    if (!focusKey) return;
    const el = document.getElementById('rp-refrepo-row-' + focusKey);
    if (!el) return;
    scrollPageTo(el, 'center');
    el.classList.add('rp-row-flash');
    const t = window.setTimeout(() => el.classList.remove('rp-row-flash'), 1400);
    return () => { window.clearTimeout(t); el.classList.remove('rp-row-flash'); };
  }, [focusKey, pager.page]);

  if (!rows.length) {
    return (
      <div className="rp-block-empty">
        <div className="rp-block-empty-t">{isGroup ? '这个分组还没有参考仓库' : '还没有登记参考仓库'}</div>
        <div className="rp-block-empty-d">
          参考仓库是「拿来看的本机代码」——登记进来之后可以和开发仓库并列出现在任务上下文里。
        </div>
        <Button onClick={onManage}>打开参考仓库管理</Button>
      </div>
    );
  }

  return (
    <div className="rp-table-wrap" id="rp-refs">
      <table className="rp-table rp-table-ref">
        <thead>
          <tr>
            <th scope="col" style={{ width: '26%' }}>参考仓库</th>
            <th scope="col" style={{ width: '24%' }}>远程地址</th>
            <th scope="col">绑定对象</th>
            <th scope="col" style={{ width: '400px' }}>操作</th>
          </tr>
        </thead>
        <tbody>
          {pager.items.map((r) => {
            const c = checkOf.get(r.id);
            const groups = boardList
              .map((b) => {
                const l = (b.refs || []).find((x) => x.id === r.key);
                return l ? { board: b } : null;
              })
              .filter((l): l is { board: BoardRecord } => l !== null);
            const direct = refRepoBackLinks.get(r.key) || [];
            const open = !!expand[r.id];
            const LIMIT = 3;
            return (
              <tr key={r.key || r.id} id={'rp-refrepo-row-' + r.key}>
                <td className="rp-ref-cell-name">
                  <strong>
                    <span className={'rp-ref-dot' + (c ? (c.ok ? ' ok' : ' bad') : '')}
                      title={c ? (c.ok ? '检查通过' : (c.issues || []).join('\n')) : '尚未检查'} />
                    {acts.detail ? (
                      <button type="button" className="rp-name-link" title={`查看「${r.name}」的属性与绑定`}
                        onClick={() => acts.detail?.(r)}>{r.name}</button>
                    ) : r.name}
                  </strong>
                  <DocsEntry docs={r.descDocs} repoKey={r.key} repoName={r.name} onOpen={() => onDocs(r)} />
                </td>
                <td className="mono rp-ref-cell-remote">
                  <Copyable text={r.remote || ''} title="点击复制远程地址">{r.remote || '（无）'}</Copyable>
                </td>
                <td className="rp-ref-cell-links">
                  {(groups.length || direct.length) ? (
                    <>
                      {groups.length ? (
                        <div className="rp-bind-row">
                          <span className="rp-bind-label">组</span>
                          {(open ? groups : groups.slice(0, LIMIT)).map((l) => (
                            <span className="rp-link-chip rp-link-chip-group" key={'board:' + l.board.id}>
                              <button className="rp-link-chip-main"
                                title={['点击跳到这个分组', '组级绑定（组内共享）'].join('\n')}
                                onClick={() => onGoBind('board', l.board.id)}>
                                <b>组</b>
                                <span className="rp-link-chip-name">{l.board.name}</span>
                              </button>
                              <button className="rp-link-chip-x" title="从这个分组摘除（不影响其它分组与仓库级绑定）"
                                onClick={() => onUnbindGroup(r, l.board.id)}>×</button>
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {direct.length ? (
                        <div className="rp-bind-row">
                          <span className="rp-bind-label">仓</span>
                          {(open ? direct : direct.slice(0, LIMIT)).map((d) => (
                            <span className="rp-link-chip rp-link-chip-repo" key={'repo:' + d.repo.key}>
                              <button className="rp-link-chip-main"
                                title={['直接绑定到这个仓库（不经过组）', `仓库 key: ${d.repo.key}`, '点击定位到仓库行'].join('\n')}
                                onClick={() => onGoBind('repo', d.repo.key)}>
                                <b>仓</b>
                                <span className="rp-link-chip-name">{d.repo.name}</span>
                              </button>
                              <button className="rp-link-chip-x" title="从这个仓库摘除（不影响组级绑定）"
                                onClick={() => onUnbindRepo(r, d.repo.key)}>×</button>
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {groups.length + direct.length > LIMIT * 2 ? (
                        <button className="rp-bind-toggle"
                          onClick={() => setExpand((m) => ({ ...m, [r.id]: !open }))}>
                          {open ? '收起' : `展开全部 ${groups.length + direct.length}`}
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <span className="muted rp-refs-none">未绑定</span>
                      <Button small className="rp-ref-bind" onClick={() => onBind(r)}>绑定…</Button>
                    </>
                  )}
                </td>
                <td className="rp-acts rp-acts-wrap">
                  {/* #216：参考仓库行与开发仓库行同一套工具区（kind=repos-row-ref）——
                      高频动作上栏、「绑定…」收进「更多」，配置与开发仓库行共享一份。 */}
                  {/* #375：分组视图的「移出本组」同样收进「更多」；非分组视图按实例隐藏。 */}
                  <ToolActsBar
                    kind="repos-row-ref"
                    renderers={{
                      sync: () => <Button small title="拉取最新（git fetch / pull）" onClick={() => onSync(r)}><span className="rp-btn-ico"><IconSync size={12} /></span>同步</Button>,
                      edit: () => <Button small onClick={() => acts.edit(r)}><span className="rp-btn-ico"><IconEdit size={12} /></span>编辑</Button>,
                      open: () => <Button small title="在文件管理器中打开" onClick={() => acts.open(r)}><span className="rp-btn-ico"><IconOpen size={12} /></span>打开</Button>,
                      del: () => <Button small danger onClick={() => acts.del(r)}><span className="rp-btn-ico"><IconTrash size={12} /></span>删除</Button>,
                    }}
                    actions={{
                      sync: () => onSync(r),
                      edit: () => acts.edit(r),
                      open: () => acts.open(r),
                      del: () => acts.del(r),
                      bind: () => onBind(r),
                      unbind: isGroup && group ? () => onUnbindGroup(r, group.id) : undefined,
                    }}
                    titles={{
                      more: '行内操作：' + r.name,
                      sync: '拉取最新（git fetch / pull）',
                      open: '在文件管理器中打开',
                      bind: '管理它绑在哪些组 / 仓库',
                      del: '删除参考仓库登记（磁盘文件不受影响）',
                      unbind: '只从这个分组摘除（不影响其它分组）',
                    }}
                    hide={{ unbind: !(isGroup && group) }}
                    moreHeading={'行内操作 · ' + r.name}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="rp-table-foot">
        <Pager page={pager.page} pageCount={pager.pageCount} total={pager.total}
          unit="个参考仓库" onPage={pager.setPage} />
      </div>
    </div>
  );
}
