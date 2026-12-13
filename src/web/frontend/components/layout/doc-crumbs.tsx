// 文档页的 VS Code 式面包屑——与任务页（vsc-crumbs）同一套交互，只到**文档级**：
// 三段：命名空间 > 归属（组 / 队列）> 文档。
//   · ns 段复用 vsc-crumbs-model 同一份数据口径；
//   · 归属段的 `›` 展开 = **该归属的 ref 文档**（不是任务——文档页的层级到文档为止）；
//   · 文档段下拉 = 当前归属的其余文档。
// 数据：一次拉全量归属（GET /api/docs/bindings 不带参数），前端按归属过滤，
// 不做逐宿主 N+1；doc-bus 广播后跟随刷新。
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app-context.jsx';
import { useToast } from '../toast/index.jsx';
import VscCrumbMenu from './vsc-crumb-menu.jsx';
import type { CrumbAnchor } from './vsc-crumb-menu.jsx';
import { nsFirstTargetOf, nsOwnerRowsOf } from './vsc-crumbs-model.js';
import type { VscSibling } from './vsc-crumbs-model.js';
import { docsBindings } from '../../refs/api.js';
import type { BindingRow } from '../../refs/api.js';
import { docLabelOf, encodeDocRef } from '../../routes/doc-ref.js';
import { onDocsChanged } from '../../modules/md/doc-bus.js';
import type { Prefs, RepoData } from '../../types.js';
// .vsc-crumb* 样式原先只由任务页引入、落在 task 懒加载 chunk——直接打开 /doc
// （如从组页文档列表进来）时样式表没加载，面包屑退化成浏览器默认按钮。
import './vsc-crumbs.css';

type SegKind = 'ns' | 'owner' | 'doc';

/** 面包屑一段：label + 同级清单（空清单 = 点了没反应，按钮 disabled）。 */
interface Seg {
  kind: SegKind;
  label: string;
  siblings: VscSibling[];
}

/** 展开中的段：锚点 + 段类型（记类型不记对象——15s 刷新会重建 segments）。 */
interface MenuState {
  anchor: CrumbAnchor;
  kind: SegKind;
}

const docIdOfRow = (b: BindingRow): string => 'ref:' + String(b.refId);
const rowLabelOf = (b: BindingRow): string =>
  String(b.title || b.desc || b.summary || b.refId);

/** 行 → 打开这条文档的 hash：repo 文档带 repo=，组域文档带 board=（+组名，地址要能复现）。 */
function docHashOf(b: BindingRow, boardNameOf: (id: string) => string): string {
  let q: string;
  if (b.type === 'repo') {
    q = 'repo=' + encodeURIComponent(String(b.repoKey || ''));
  } else {
    const gid = String(b.groupKey || b.repoKey || '');
    const name = boardNameOf(gid);
    q = 'board=' + encodeURIComponent(gid) + (name ? '&name=' + encodeURIComponent(name) : '');
  }
  return '#/doc?ref=' + encodeDocRef(docIdOfRow(b)) + '&' + q;
}

export default function DocCrumbs() {
  const app = useApp();
  const toast = useToast();
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [bindings, setBindings] = useState<BindingRow[] | null>(null);

  const route: Record<string, string> = (app.route || {}) as Record<string, string>;
  const isDoc = route.view === 'doc';
  const docId = String(route.key || '');
  const repoKey = String(route.repoKey || '');
  const boardKey = String(route.boardKey || '');
  const boardName = String(route.boardName || '');

  // 全量归属清单（轻量行）：文档保存 / 新建 / 删除后 doc-bus 广播，这里跟着刷新。
  useEffect(() => {
    if (!isDoc) {
      setBindings(null);
      return;
    }
    let alive = true;
    const load = () => {
      docsBindings({})
        .then((d) => { if (alive) setBindings(d.bindings || []); })
        .catch(() => { if (alive) setBindings([]); });
    };
    load();
    const off = onDocsChanged(load);
    return () => { alive = false; if (off) off(); };
  }, [isDoc]);

  const rows = app.rows || [];
  // app 上下文里这两个字段还是松类型（{}），vsc-crumbs-model 的入口都是 Partial 形参——
  // 在这里按真实形状收窄一次，下游就按强类型走。
  const repoData = (app.repoData || {}) as Partial<RepoData>;
  const prefs = (app.prefs || {}) as Partial<Prefs>;

  const segments = useMemo((): Seg[] => {
    if (!isDoc) return [];
    const nsList: Array<{ id: string; name?: string; items?: string[] }> = Array.isArray(prefs.namespaces)
      ? prefs.namespaces
      : [];
    // URL 的 board= 值随打开方漂移：docHashOf 带绑定行的冻结 key（group/nx），组页带
    // board.id（b_…）。ns items、归属行、绑定行的键各用一种——先归一化出 board 行，
    // ns 查找用 id，绑定行比对同时接受 id 与冻结 key（findBoard 同一套口径）。
    const boardRow = boardKey
      ? (repoData.boards || []).find(
          (b: { id?: string; key?: string; name?: string }) =>
            String(b.id) === boardKey ||
            String(b.key || '') === boardKey ||
            String(b.name || '').toLowerCase() === boardKey.toLowerCase()
        ) || null
      : null;
    const curBoardId = boardRow ? String(boardRow.id) : boardKey;
    const curGroupKeys = new Set(
      [curBoardId, boardKey, boardRow ? String(boardRow.key || '') : ''].filter(Boolean)
    );
    const inCurGroup = (v: unknown): boolean => curGroupKeys.has(String(v || ''));
    const boardNameOf = (id: string): string => {
      const b = (repoData.boards || []).find(
        (x: { id?: string; key?: string; name?: string }) =>
          String(x.id) === id || String(x.key || '') === id
      );
      return b ? String(b.name || '') : '';
    };
    // 命名空间：items 命中仓库 key 或 'board:<id>'（与任务页 vscTrailOf 同一判定）
    const ns = nsList.find(
      (n) => Array.isArray(n.items) && n.items.includes(repoKey ? repoKey : 'board:' + curBoardId)
    ) || null;

    // ── 段 1：命名空间（下拉 = 其余 ns，点击先切侧栏再落成员页）──
    const nsSiblings: VscSibling[] = nsList
      .filter((n) => !ns || n.id !== ns.id)
      .map((n) => ({ label: String(n.name || n.id), hash: '', nsId: n.id, iconName: 'flow' }));

    const list = bindings || [];

    // ── 段 2：归属（下拉 = 该 ns 的组行 + 队列行；`›` 展开 = 该归属的 ref 文档）──
    const ownerRows = ns ? nsOwnerRowsOf(ns, rows, repoData) : [];
    const ownerSiblings: VscSibling[] = ownerRows
      .filter((r) =>
        r.kind === 'group'
          ? String(r.boardId || '') !== curBoardId
          : !!r.topic && String((r.topic.repo && r.topic.repo.key) || '') !== repoKey
      )
      .map((r) => {
        if (r.kind === 'group' && r.board) {
          const gid = String(r.boardId || '');
          const gkey = String((r.board as { key?: string }).key || '');
          // 绑定行（ref_bindings）存的是冻结 key（group/nx），归属行是 board.id——两边都收
          const kidKeys = new Set([gid, gkey].filter(Boolean));
          // 组文档域（与 docs.bindings 的 group 视图同口径）：组本身 + 组内绑定 +
          // 成员 / 参考仓库自己的文档
          const memberKeys = new Set(
            ((Array.isArray(r.board.repos) ? r.board.repos : []) as Array<{ key?: string }>)
              .map((m) => (m && m.key ? String(m.key) : ''))
              .filter(Boolean)
          );
          const kids: VscSibling[] = list
            .filter((b) =>
              (b.type === 'group' && kidKeys.has(String(b.repoKey || ''))) ||
              kidKeys.has(String(b.groupKey || '')) ||
              (b.type === 'repo' && memberKeys.has(String(b.repoKey || '')))
            )
            .map((b) => ({
              label: rowLabelOf(b),
              hash: docHashOf(b, boardNameOf),
              note: b.main ? '主篇' : undefined,
            }));
          const s: VscSibling = { label: r.label, hash: r.hash, iconName: 'board' };
          if (kids.length) s.children = kids;
          return s;
        }
        const t = r.topic!;
        const rk = t.repo && t.repo.key ? String(t.repo.key) : '';
        // 仓库行展开 = 这个仓库自己的文档（type=repo，与 host 视图同口径）
        const kids: VscSibling[] = list
          .filter((b) => b.type === 'repo' && String(b.repoKey || '') === rk)
          .map((b) => ({
            label: rowLabelOf(b),
            hash: docHashOf(b, boardNameOf),
            note: b.main ? '主篇' : undefined,
          }));
        const s: VscSibling = {
          label: r.label,
          hash: r.hash,
          topicKey: String(t.key),
          repoKey: rk,
          cwd: String(t.cwd || ''),
          dirName: r.label,
        };
        if (kids.length) s.children = kids;
        return s;
      });
    const ownerLabel = repoKey
      ? String(
          ((repoData.repos || []).find((r: { key?: string; name?: string }) => String(r.key) === repoKey) || {})
            .name || repoKey
        )
      : String(
          (boardRow && boardRow.name) ||
            boardName ||
            ((repoData.boards || []).find((b: { id?: string; name?: string }) => String(b.id) === boardKey) || {})
              .name ||
            boardKey
        );

    // ── 段 3：文档（下拉 = 当前归属的其余文档；主篇行尾标「主篇」）──
    // 归属过滤与 docs.bindings 的 host / group 视图同口径：
    //   仓库 → 只看 type=repo 的自己；组 → 组本身 + 组内绑定 + 成员 / 参考仓库自己的文档
    // 组行比对同时接受 board.id 与冻结 key（绑定行存的是后者）
    const board = boardRow;
    const memberKeys = new Set(
      ((Array.isArray(board && board.repos) ? (board as { repos?: Array<{ key?: string }> }).repos : []) || [])
        .map((m) => (m && m.key ? String(m.key) : ''))
        .filter(Boolean)
    );
    const curOwnerDocs = repoKey
      ? list.filter((b) => b.type === 'repo' && String(b.repoKey || '') === repoKey)
      : list.filter((b) =>
          (b.type === 'group' && inCurGroup(b.repoKey)) ||
          inCurGroup(b.groupKey) ||
          (b.type === 'repo' && memberKeys.has(String(b.repoKey || '')))
        );
    const cur = curOwnerDocs.find((b) => docIdOfRow(b) === docId);
    const docLabel = cur ? rowLabelOf(cur) : docLabelOf(docId);
    const docSiblings: VscSibling[] = curOwnerDocs
      .filter((b) => docIdOfRow(b) !== docId)
      .map((b) => ({
        label: rowLabelOf(b),
        hash: docHashOf(b, boardNameOf),
        note: b.main ? '主篇' : undefined,
      }));

    const segs: Seg[] = [
      { kind: 'ns', label: ns ? String(ns.name || ns.id) : '未分组', siblings: nsSiblings },
      { kind: 'owner', label: ownerLabel || '文档', siblings: ownerSiblings },
      { kind: 'doc', label: docLabel, siblings: docSiblings },
    ];
    return segs;
  }, [isDoc, docId, repoKey, boardKey, boardName, prefs, rows, repoData, bindings]);

  if (!isDoc) return null;

  const copyText = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(what);
    } catch {
      toast('复制失败：剪贴板不可用');
    }
  };

  // 面板贴被点的段（按钮 rect）——与任务页同一套定位
  const openSiblings = (seg: Seg, e: { currentTarget: HTMLElement }) => {
    if (!seg.siblings.length) return;
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ anchor: { left: r.left, bottom: r.bottom }, kind: seg.kind });
  };

  const pickSibling = (s: VscSibling) => {
    setMenu(null);
    if (s.nsId) {
      // 命名空间项：先切侧栏分区，再落它的首个成员页（与任务页同一套）
      app.patchPrefs?.({ focusNs: s.nsId });
      const ns = ((app.prefs || {}).namespaces || []).find((n: { id?: string }) => n.id === s.nsId);
      const hash = nsFirstTargetOf(ns, app.rows || [], (app.repoData || {}).boards || []);
      if (hash && app.onNavigate) app.onNavigate(hash);
      else toast(`已切到「${s.label}」（还没有可打开的目录）`);
      return;
    }
    if (s.hash && app.onNavigate) app.onNavigate(s.hash);
    else toast(`「${s.label}」没有可打开的落点`);
  };

  const menuSeg = menu ? segments.find((s) => s.kind === menu.kind) || null : null;

  return (
    <div className="vsc-crumbs">
      <nav className="vsc-crumbs-path" aria-label="当前位置">
        {segments.map((seg, i) => (
          <span key={seg.kind} className={'vsc-crumb' + (i === segments.length - 1 ? ' is-cur' : '')}>
            {i > 0 && (
              <span className="vsc-sep" aria-hidden>
                &gt;
              </span>
            )}
            <button
              type="button"
              className="vsc-crumb-t"
              disabled={!seg.siblings.length}
              title={seg.siblings.length ? `显示「${seg.label}」的同级` : seg.label}
              onClick={(e) => openSiblings(seg, e)}
            >
              {seg.label}
            </button>
          </span>
        ))}
      </nav>
      {menu && menuSeg && (
        <VscCrumbMenu
          key={menu.kind}
          anchor={menu.anchor}
          title={menuSeg.label}
          items={menuSeg.siblings}
          currentTopicKey=""
          onPick={pickSibling}
          onCopy={copyText}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
