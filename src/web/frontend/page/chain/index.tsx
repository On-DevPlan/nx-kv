// 任务链面板（右侧边栏标签）：页签内两个视图——树 / 谱系图（#403 删掉详情页签）。
//
// 两个视图都是**导航**：点一行 = 立刻在主区打开该任务（单击即可，不再双击）。
// 数据走 GET /api/localtasks/chain（tree 是结构真相：整棵谱系树，防环、限深）。
//
// 链根不变就不重拉（#403 卡顿主因）：树是「链根」的投影——同一棵谱系树里换当前
// 任务，树结构一字不差，只有「当前」标记在挪。所以按 id 命中缓存即复用整棵树，
// 不重发请求、不重建 37~53 行、不把面板打成 loading。
// 缓存按「队列 key + id」判命中：task id 是队列内编号，换队列会撞号。
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app-context.jsx';
import { getTaskChain } from '../dir/api.js';
import { findGroupTask, findTaskRefByRowId } from '../dir/task-utils.js';
import { queueAnchorJump } from '../dir/task-anchor.js';
import { openBesideMain } from '../../workspace.js';
import { requestAnchorJump } from '../../modules/md/doc-bus.js';
import {
  buildRows, ancestorsOf, nodeById, kindLabelOf, layoutMap, spineIdsOf, MAX_DEPTH,
} from './chain-model.js';
import type { ChainTreeNode } from '../dir/task-utils.js';
import type { LocalTopic } from '../../types.js';
import './chain.css';

const STATUS_DOT: Record<string, string> = {
  pending: '#8A8F98',
  claimed: '#C99A2E',
  done: '#2F6F5E',
  cancelled: '#C0392B',
  plan: '#9AA0A8',
};

/** kind 标签的语义色（评论蓝 / 分支紫；反馈走主色）。 */
const KIND_CLASS: Record<string, string> = { comment: 'is-comment', fork: 'is-fork' };

interface ChainPanelProps {
  /** 目录页的队列 key（与主区 page 面板同形） */
  dirKey?: string;
  /** 组锚定页的看板 id：任务落在哪个成员队列要在这里解析 */
  groupId?: string;
  task?: string | number;
}

type SubView = 'tree' | 'map';

/** 集合里加/删一个值（返回新集合，不改原对象）。 */
function toggleSet(set: Set<string>, v: string): Set<string> {
  const next = new Set(set);
  if (next.has(v)) next.delete(v);
  else next.add(v);
  return next;
}

/**
 * 评论锚的落点：锚的 target 存的是**被评论那条任务**的全局行 id——它不一定是链上的
 * 父节点（中间可能隔着反馈轮），所以先按 rowId 找任务，找不到才退回父节点。
 */
function targetOf(
  rows: LocalTopic[] | null | undefined,
  topicKey: string,
  node: ChainTreeNode,
  parent: ChainTreeNode | null,
): { key: string; task: string; rowId: number } | null {
  const ref = findTaskRefByRowId(rows, node.anchor?.target?.id);
  if (ref) return ref;
  if (!parent) return null;
  return {
    key: String(parent.key || topicKey || ''),
    task: String(parent.id),
    rowId: Number((parent as ChainTreeNode & { rowId?: number }).rowId ?? 0),
  };
}

// ── 树行（memo 化）：只有「当前」标记挪动时重渲染那一两行，不是整棵树 ──
interface RowProps {
  node: ChainTreeNode;
  depth: number;
  hiddenDeep: number;
  folded: boolean;
  isCur: boolean;
  onOpen: (n: ChainTreeNode) => void;
  onToggleFold: (n: ChainTreeNode) => void;
  onToggleDeep: (n: ChainTreeNode) => void;
  onLocate: (n: ChainTreeNode) => void;
  onQuote: (n: ChainTreeNode) => void;
}

const ChainRowView = memo(function ChainRowView({
  node, depth, hiddenDeep, folded, isCur, onOpen, onToggleFold, onToggleDeep, onLocate, onQuote,
}: RowProps) {
  const dot = STATUS_DOT[String(node.status || '')] || '#8A8F98';
  const label = kindLabelOf(node.forkKind, depth);
  const kc = KIND_CLASS[String(node.forkKind || '')] || '';
  const anchor = node.anchor || null;
  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        className={`kchain-row${isCur ? ' is-cur' : ''}${node.missing ? ' is-missing' : ''}`}
        style={{ paddingLeft: 6 + depth * 12, ['--kd' as string]: `${depth * 12}px` }}
        data-id={String(node.id)}
        title={isCur ? '当前任务（主区正在看这条）' : '在主区打开这条任务'}
        onClick={() => onOpen(node)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onOpen(node);
        }}
      >
        <span className="kchain-guide" aria-hidden />
        <button
          type="button"
          className={`kchain-tw${(node.children || []).length ? '' : ' is-empty'}`}
          title={folded ? '展开子树' : '折叠子树'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFold(node);
          }}
        >
          {folded ? '▸' : '▾'}
        </button>
        {label ? <span className={`kchain-kind ${kc}`.trim()}>{label}</span> : null}
        <span className="kchain-id mono">#{node.id}</span>
        <span className="kchain-tt" title={String(node.excerpt || '')}>{String(node.excerpt || '')}</span>
        <span className="kchain-rnd mono">R{node.round ?? 1}</span>
        {/* 评论锚入口（#403：详情页签删了，入口挪到带锚的行上） */}
        {anchor ? (
          <>
            <button
              type="button"
              className="kchain-act"
              data-act="locate"
              title="定位原文：跳到被评论的那一段"
              onClick={(e) => {
                e.stopPropagation();
                onLocate(node);
              }}
            >
              定位原文
            </button>
            <button
              type="button"
              className="kchain-act"
              data-act="quote"
              title="引用原文：右侧并排显示被评论的那一段"
              onClick={(e) => {
                e.stopPropagation();
                onQuote(node);
              }}
            >
              引用原文
            </button>
          </>
        ) : null}
        {hiddenDeep > 0 ? (
          <button
            type="button"
            className="kchain-cap mono"
            title="展开深层派生（缩进已封顶）"
            onClick={(e) => {
              e.stopPropagation();
              onToggleDeep(node);
            }}
          >
            +{hiddenDeep} 深层
          </button>
        ) : null}
        <span className="dot" style={{ background: dot }} aria-hidden />
      </div>
      {hiddenDeep > 0 ? (
        <button
          type="button"
          className="kchain-tfold"
          style={{ marginLeft: 14 + depth * 12 }}
          title={`缩进已封顶（${MAX_DEPTH} 层），点开被收起的深层派生`}
          onClick={() => onToggleDeep(node)}
        >
          ▸ 展开 {hiddenDeep} 条深层派生
        </button>
      ) : null}
    </div>
  );
});

export default function ChainPanel({ dirKey, groupId, task }: ChainPanelProps) {
  const app = useApp();
  const id = Number(task) || 0;

  // 组锚定页的 dirKey 其实是 boardId，任务物理落点要从成员队列里找（与任务页同一口径）。
  // config 由主区切换时同步推过来（workspace/syncChainPanel），这里只做解析。
  const topicKey = useMemo(() => {
    if (!groupId || dirKey) return dirKey || '';
    const rows = app.rows || [];
    const boards = (app.repoData && app.repoData.boards) || [];
    const resolved = findGroupTask(rows, boards, groupId, task == null ? '' : task);
    return (resolved && resolved.topic && resolved.topic.key) || '';
  }, [groupId, dirKey, task, app.rows, app.repoData]);

  const [tree, setTree] = useState<ChainTreeNode | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [sub, setSub] = useState<SubView>('tree');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [deepOpen, setDeepOpen] = useState<Set<string>>(new Set());
  const treeRef = useRef<HTMLDivElement | null>(null);
  /**
   * 最近一次拉到的整棵树（缓存）：链根不变时复用，不重发请求、不重建。
   * 连**队列 key** 一起存：task id 是队列内编号，换队列会撞号，
   * 只按 id 命中会把上一个队列的树当成当前队列的（#403）。
   */
  const cachedTree = useRef<{ key: string; tree: ChainTreeNode } | null>(null);

  useEffect(() => {
    if (!id) {
      cachedTree.current = null;
      setTree(null);
      setErr('');
      return undefined;
    }
    // 同一棵谱系树：当前任务变了但树结构没变（链根没变）→ 直接复用缓存。
    // 这一步消掉了「每次换任务都重拉整条链 + 重建几十行」的卡顿（#403）。
    const cached = cachedTree.current;
    if (cached && cached.key === (topicKey || '') && nodeById(cached.tree, id)) {
      setTree(cached.tree);
      setErr('');
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setErr('');
    const query = `key=${encodeURIComponent(topicKey || '')}&id=${id}`;
    getTaskChain(query)
      .then((d) => {
        if (cancelled) return;
        const next = (d && d.tree) || null;
        cachedTree.current = next ? { key: topicKey || '', tree: next } : null;
        setTree(next);
      })
      .catch((e) => {
        if (cancelled) return;
        cachedTree.current = null;
        setTree(null);
        setErr(String((e as Error).message || e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, topicKey]);

  const spine = useMemo(() => (tree ? spineIdsOf(tree) : new Set<string>()), [tree]);
  const rows = useMemo(
    () => (tree ? buildRows(tree, spine, { filter, q }, collapsed, deepOpen) : []),
    [tree, spine, filter, q, collapsed, deepOpen],
  );
  const map = useMemo(() => (tree ? layoutMap(tree, spine) : null), [tree, spine]);
  // 「当前」= 主区正在看的那条（由面板 config 推来），不依赖服务端按查询任务打的标记
  const curNode = useMemo(() => nodeById(tree, id), [tree, id]);

  // 回调保持稳定：app.rows / app.model 每次轮询换身份，进依赖会让 memo 失效、
  // 整棵树跟着重渲染（#403 卡顿的另一半）。最新值放 ref，读取时再取。
  const latest = useRef({ openPage: app.openPage, rows: app.rows, model: app.model, topicKey, id });
  latest.current = { openPage: app.openPage, rows: app.rows, model: app.model, topicKey, id };

  /** 点一行 = 立刻在主区打开（单击即跳转，不再等双击）。 */
  const onOpen = useCallback((node: ChainTreeNode) => {
    const { openPage, topicKey: tk } = latest.current;
    if (!openPage) return;
    openPage({
      dirKey: String(node.key || tk || ''),
      task: String(node.id),
      name: `#${node.id}`,
    });
  }, []);

  const onToggleFold = useCallback((node: ChainTreeNode) => {
    const key = String(node.id);
    setCollapsed((c) => toggleSet(c, key));
  }, []);

  const onToggleDeep = useCallback((node: ChainTreeNode) => {
    const key = String(node.id);
    setDeepOpen((d) => toggleSet(d, key));
  }, []);

  // 评论锚定位：锚的 target 存的是**被评论那条任务**的全局行 id——它不一定是链上的父节点
  // （中间可能隔着反馈轮），所以先按 rowId 找任务，找不到才退回父节点。
  /**
   * 定位：锚在别处就先切主区，再把跳转挂起——新页面挂载、正文就绪后自己滚到那一段。
   */
  const onLocate = useCallback((node: ChainTreeNode) => {
    const a = node.anchor;
    const { openPage, topicKey: tk, id: cur, rows } = latest.current;
    const path = cachedTree.current ? ancestorsOf(cachedTree.current.tree, node.id) : [];
    const parent = path[path.length - 1] || null;
    const tgt = targetOf(rows, tk, node, parent);
    if (!a || !tgt) return;
    const here = tgt.key === String(tk || '') && tgt.task === String(cur);
    if (here) {
      requestAnchorJump({ anchor: a });
      return;
    }
    if (!openPage) return;
    openPage({ dirKey: tgt.key, task: tgt.task, name: `#${tgt.task}` });
    queueAnchorJump({ rowId: tgt.rowId, key: tgt.key, task: tgt.task }, a);
  }, []);

  // 引用原文：右侧并排显示被评论的那一段（面板自己去原文里解析锚）
  const onQuote = useCallback((node: ChainTreeNode) => {
    const { model, topicKey: tk, rows } = latest.current;
    if (!model) return;
    const path = cachedTree.current ? ancestorsOf(cachedTree.current.tree, node.id) : [];
    const parent = path[path.length - 1] || null;
    const tgt = targetOf(rows, tk, node, parent);
    if (!tgt) return;
    openBesideMain(model, {
      component: 'quote',
      name: '引用原文',
      config: { dirKey: tgt.key, task: tgt.task, anchorJson: node.anchor ? JSON.stringify(node.anchor) : '' },
    });
  }, []);

  const gotoCurrent = useCallback(() => {
    const cur = latest.current.id;
    setCollapsed(new Set());
    setQ('');
    setFilter('');
    requestAnimationFrame(() => {
      treeRef.current?.querySelector(`[data-id="${cur}"]`)?.scrollIntoView({ block: 'center' });
    });
  }, []);

  if (!id) {
    return <div className="pad muted">主区还没有打开任务</div>;
  }

  const renderMap = () => {
    if (!map) return null;
    const cardW = 118;
    return (
      <div className="kchain-map">
        <div className="kchain-mapcanvas" style={{ width: map.width, height: map.height }}>
          <svg width={map.width} height={map.height} style={{ position: 'absolute', inset: 0 }}>
            {map.edges.map((e, i) => {
              const x1 = e.from.x + cardW, y1 = e.from.y + 20, x2 = e.to.x, y2 = e.to.y + 20;
              const mx = (x1 + x2) / 2;
              return (
                <path
                  key={i}
                  className={e.spine ? 'is-spine' : ''}
                  d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
                />
              );
            })}
          </svg>
          {map.cards.map((c) => (
            <div
              key={String(c.node.id)}
              role="button"
              tabIndex={0}
              className={`kchain-mcard${c.spine ? '' : c.node.forkKind === 'fork' ? ' is-fork' : ' is-br'}${String(c.node.id) === String(id) ? ' is-cur' : ''}`}
              style={{ left: c.x, top: c.y }}
              data-id={String(c.node.id)}
              title="在主区打开这条任务"
              onClick={() => onOpen(c.node)}
              onKeyDown={(e) => { if (e.key === 'Enter') onOpen(c.node); }}
            >
              <div className="kchain-mr mono">#{c.node.id} · R{c.node.round ?? 1} · {kindLabelOf(c.node.forkKind, c.spine ? 0 : 1)}</div>
              <div className="kchain-me" title={String(c.node.excerpt || '')}>{String(c.node.excerpt || '')}</div>
            </div>
          ))}
          {map.tail ? (
            <div className="kchain-mcard kchain-mtail" style={{ left: map.tail.x, top: map.tail.y }}>
              <div className="kchain-mr mono">R{map.tail.fromRound} → R{map.tail.toRound}</div>
              <div className="kchain-me">+{map.tail.hidden} 轮线性延续</div>
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className="kchain-panel">
      <div className="kchain-head">
        任务链 <span className="mono">#{id}</span>
      </div>
      {err ? <div className="pad muted">任务链读取失败：{err}</div> : null}
      {!err && loading && !tree ? <div className="pad muted">载入中…</div> : null}
      {!err && !loading && !tree ? <div className="pad muted">这条任务还没有链</div> : null}
      {!err && tree ? (
        <>
          <div className="kchain-subtabs">
            {(['tree', 'map'] as SubView[]).map((s) => (
              <button
                key={s}
                type="button"
                className={`kchain-subtab${sub === s ? ' on' : ''}`}
                onClick={() => setSub(s)}
              >
                {s === 'tree' ? '树' : '谱系图'}
              </button>
            ))}
            <span className="kchain-sp" />
            <button type="button" className="kchain-quick mono" title="定位当前轮" onClick={gotoCurrent}>
              ◎ R{curNode?.round ?? '·'}
            </button>
          </div>
          <div className="kchain-toolrow">
            <input
              value={q}
              placeholder="搜 #id / 关键字"
              onChange={(e) => setQ(e.target.value)}
            />
            <button
              type="button"
              className={!filter ? 'on' : ''}
              onClick={() => setFilter('')}
            >
              全部
            </button>
            <button
              type="button"
              className={filter === 'branch' ? 'on' : ''}
              onClick={() => setFilter('branch')}
            >
              旁支
            </button>
          </div>
          {sub === 'tree' ? (
            <div className="kchain-tree" ref={treeRef}>
              {rows.map((r) => (
                <ChainRowView
                  key={String(r.node.id)}
                  node={r.node}
                  depth={r.depth}
                  hiddenDeep={r.hiddenDeep}
                  folded={collapsed.has(String(r.node.id))}
                  isCur={String(r.node.id) === String(id)}
                  onOpen={onOpen}
                  onToggleFold={onToggleFold}
                  onToggleDeep={onToggleDeep}
                  onLocate={onLocate}
                  onQuote={onQuote}
                />
              ))}
              {!rows.length ? <div className="pad muted">没有命中的节点</div> : null}
            </div>
          ) : null}
          {sub === 'map' ? renderMap() : null}
        </>
      ) : null}
    </div>
  );
}
