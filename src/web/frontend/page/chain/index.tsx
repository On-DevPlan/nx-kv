// 任务链面板（右侧边栏标签，#401 按 .tool/ui/400 方案 B 定稿重做）：
// 页签内分三视图——树（日常跳转）/ 谱系图（分叉总览）/ 详情（字段与祖先/后代跳转），
// 不含轮次标尺行（主人明确去掉）；轮次定位靠树行尾 Rxx 徽标 + 「◎ Rn」一键回当前轮。
//
// 数据走 GET /api/localtasks/chain（tree 字段是结构真相：整棵谱系树，防环、限深）。
// 链是导航不是内容：点树行换主区、右栏不动；评论锚的「定位 / 引用原文」保留。
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app-context.jsx';
import { getTaskChain } from '../dir/api.js';
import { findGroupTask, findTaskRefByRowId } from '../dir/task-utils.js';
import { queueAnchorJump } from '../dir/task-anchor.js';
import { openBesideMain } from '../../workspace.js';
import { requestAnchorJump } from '../../modules/md/doc-bus.js';
import {
  buildRows, ancestorsOf, flattenTree, kindLabelOf, layoutMap,
  spineIdsOf, MAX_DEPTH,
} from './chain-model.js';
import type { ChainRow } from './chain-model.js';
import type { ChainTreeNode } from '../dir/task-utils.js';
import './chain.css';

const STATUS_LAB: Record<string, string> = {
  pending: '待领取',
  claimed: '已领取',
  done: '已完成',
  cancelled: '已取消',
  plan: '草稿',
};

/** 状态点颜色（浅色主题可读；与进程卡同一套语义） */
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

type SubView = 'tree' | 'map' | 'detail';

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
  const [sel, setSel] = useState<string>('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [deepOpen, setDeepOpen] = useState<Set<string>>(new Set());
  const treeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!id) {
      setTree(null);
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
        setTree((d && d.tree) || null);
        setSel(String(id));
      })
      .catch((e) => {
        if (cancelled) return;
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
  const currentId = useMemo(() => {
    if (!tree) return '';
    const hit = flattenTree(tree).find((n) => n.current);
    return hit ? String(hit.id) : '';
  }, [tree]);

  // 选中态切详情视图时现算（不在渲染路径里反复 DFS）
  const detail = useMemo(() => {
    if (!tree || !sel) return null;
    const flat = flattenTree(tree);
    const node = flat.find((n) => String(n.id) === sel);
    if (!node) return null;
    return {
      node,
      path: ancestorsOf(tree, sel),
      prev: flat[flat.findIndex((n) => String(n.id) === sel) - 1] || null,
      next: flat[flat.findIndex((n) => String(n.id) === sel) + 1] || null,
    };
  }, [tree, sel]);

  if (!id) {
    return <div className="pad muted">主区还没有打开任务</div>;
  }

  const openNode = (node: ChainTreeNode) => {
    if (!app.openPage) return;
    app.openPage({
      dirKey: String(node.key || topicKey || ''),
      task: String(node.id),
      name: `#${node.id}`,
    });
  };

  // 评论锚定位：锚的 target 存的是**被评论那条任务**的全局行 id——它不一定是链上的父节点
  // （中间可能隔着反馈轮），所以先按 rowId 找任务，找不到才退回父节点。
  const targetOf = (node: ChainTreeNode, parent: ChainTreeNode | null) => {
    const ref = findTaskRefByRowId(app.rows, node.anchor?.target?.id);
    if (ref) return ref;
    if (!parent) return null;
    return {
      key: String(parent.key || topicKey || ''),
      task: String(parent.id),
      rowId: (parent as ChainTreeNode & { rowId?: number }).rowId,
    };
  };

  /**
   * 定位：锚在别处就先切主区，再把跳转挂起——新页面挂载、正文就绪后自己滚到那一段。
   */
  const locateQuote = (node: ChainTreeNode, parent: ChainTreeNode | null) => {
    const a = node.anchor;
    const tgt = targetOf(node, parent);
    if (!a || !tgt) return;
    const here = tgt.key === String(topicKey || '') && tgt.task === String(id);
    if (here) {
      requestAnchorJump({ anchor: a });
      return;
    }
    if (!app.openPage) return;
    app.openPage({ dirKey: tgt.key, task: tgt.task, name: `#${tgt.task}` });
    queueAnchorJump({ rowId: tgt.rowId, key: tgt.key, task: tgt.task }, a);
  };

  // 引用原文：右侧并排显示被评论的那一段（面板自己去原文里解析锚）
  const openQuote = (node: ChainTreeNode, parent: ChainTreeNode | null) => {
    if (!app.model) return;
    const tgt = targetOf(node, parent);
    if (!tgt) return;
    openBesideMain(app.model, {
      component: 'quote',
      name: '引用原文',
      config: { dirKey: tgt.key, task: tgt.task, anchorJson: node.anchor ? JSON.stringify(node.anchor) : '' },
    });
  };

  const toggleSet = (set: Set<string>, v: string): Set<string> => {
    const next = new Set(set);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    return next;
  };

  /** 选中节点；goto = 展开挡路的折叠/深层胶囊并滚动到该行（不切视图）。 */
  const select = (node: ChainTreeNode, opts: { goto?: boolean } = {}) => {
    const key = String(node.id);
    setSel(key);
    if (opts.goto && tree) {
      // 祖先路径上有折叠/深层胶囊就先解开，行才可见
      const pathKeys = ancestorsOf(tree, key).map((p) => String(p.id));
      setCollapsed((c) => {
        const next = new Set(c);
        pathKeys.forEach((k) => next.delete(k));
        return next;
      });
      setDeepOpen((d) => {
        const next = new Set(d);
        pathKeys.forEach((k) => next.add(k));
        return next;
      });
      requestAnimationFrame(() => {
        treeRef.current?.querySelector(`[data-id="${key}"]`)?.scrollIntoView({ block: 'center' });
      });
    }
  };

  const gotoCurrent = () => {
    if (!tree) return;
    const hit = flattenTree(tree).find((n) => n.current);
    if (!hit) return;
    setCollapsed(new Set());
    setQ('');
    setFilter('');
    setSub('tree');
    setSel(String(hit.id));
    requestAnimationFrame(() => {
      treeRef.current?.querySelector(`[data-id="${String(hit.id)}"]`)?.scrollIntoView({ block: 'center' });
    });
  };

  const rowClick = (r: ChainRow) => {
    if (r.node.current) return openNode(r.node);
    setSel(String(r.node.id));
  };

  const renderKind = (node: ChainTreeNode, depth: number) => {
    const lab = kindLabelOf(node.forkKind, depth);
    if (!lab) return null;
    const kc = KIND_CLASS[String(node.forkKind || '')] || '';
    return <span className={`kchain-kind ${kc}`.trim()}>{lab}</span>;
  };

  const renderRow = (r: ChainRow) => {
    const n = r.node;
    const cur = !!n.current;
    const dot = STATUS_DOT[String(n.status || '')] || '#8A8F98';
    return (
      <div key={String(n.id)}>
        <div
          role="button"
          tabIndex={0}
          className={`kchain-row${String(n.id) === sel ? ' is-sel' : ''}${cur ? ' is-cur' : ''}${n.missing ? ' is-missing' : ''}`}
          style={{ paddingLeft: 6 + r.depth * 12, ['--kd' as string]: `${r.depth * 12}px` }}
          data-id={String(n.id)}
          title={n.current ? '当前任务（主区正在看这条）' : `选中查看详情；双击在主区打开`}
          onClick={() => rowClick(r)}
          onDoubleClick={() => openNode(n)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') rowClick(r);
          }}
        >
          <span className="kchain-guide" aria-hidden />
          <button
            type="button"
            className={`kchain-tw${(n.children || []).length ? '' : ' is-empty'}`}
            title={collapsed.has(String(n.id)) ? '展开子树' : '折叠子树'}
            onClick={(e) => {
              e.stopPropagation();
              setCollapsed((c) => toggleSet(c, String(n.id)));
            }}
          >
            {collapsed.has(String(n.id)) ? '▸' : '▾'}
          </button>
          {renderKind(n, r.depth)}
          <span className="kchain-id mono">#{n.id}</span>
          <span className="kchain-tt" title={String(n.excerpt || '')}>{String(n.excerpt || '')}</span>
          <span className="kchain-rnd mono">R{n.round ?? 1}</span>
          {r.hiddenDeep > 0 ? (
            <button
              type="button"
              className="kchain-cap mono"
              title="展开深层派生（缩进已封顶）"
              onClick={(e) => {
                e.stopPropagation();
                setDeepOpen((d) => toggleSet(d, String(n.id)));
              }}
            >
              +{r.hiddenDeep} 深层
            </button>
          ) : null}
          <span className="dot" style={{ background: dot }} aria-hidden />
        </div>
        {r.hiddenDeep > 0 ? (
          <button
            type="button"
            className="kchain-tfold"
            style={{ marginLeft: 14 + r.depth * 12 }}
            title={`缩进已封顶（${MAX_DEPTH} 层），点开被收起的深层派生`}
            onClick={() => setDeepOpen((d) => toggleSet(d, String(n.id)))}
          >
            ▸ 展开 {r.hiddenDeep} 条深层派生
          </button>
        ) : null}
      </div>
    );
  };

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
              className={`kchain-mcard${c.spine ? '' : c.node.forkKind === 'fork' ? ' is-fork' : ' is-br'}${String(c.node.id) === sel ? ' is-sel' : ''}${c.node.current ? ' is-cur' : ''}`}
              style={{ left: c.x, top: c.y }}
              data-id={String(c.node.id)}
              onClick={() => select(c.node, { goto: true })}
              onKeyDown={(e) => { if (e.key === 'Enter') select(c.node, { goto: true }); }}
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
        <div className="kchain-map-note">谱系图按分叉展示主干前 {Math.min(12, map.cards.filter((c) => c.spine).length)} 张；线性延续折叠为胶囊，点卡片联动详情。</div>
      </div>
    );
  };

  const renderDetail = () => {
    if (!detail) return <div className="pad muted">选中树或谱系图里的一个节点看详情</div>;
    const { node, path, prev, next } = detail;
    const kids = node.children || [];
    const st = STATUS_LAB[String(node.status || '')] || String(node.status || '');
    return (
      <div className="kchain-detail">
        <div className="kchain-dcrumb mono">
          <b>路径</b>
          {path.map((p) => (
            <span key={String(p.id)}>
              <button type="button" className="kchain-dlink" onClick={() => select(p, { goto: false })}>#{p.id}</button>
              <span className="kchain-dsep">/</span>
            </span>
          ))}
          <span>#{node.id} · R{node.round ?? 1}</span>
        </div>
        <div className="kchain-dhead">
          <div className="kchain-chips">
            <span className="kchip kchip-hl">{kindLabelOf(node.forkKind, path.length)}</span>
            <span className="kchip mono">#{node.id}</span>
            <span className="kchip mono">R{node.round ?? 1}</span>
            {node.current ? <span className="kchip kchip-hl">当前</span> : null}
            {node.missing ? <span className="kchip">已不在队列</span> : null}
            {node.truncated ? <span className="kchip">子树过深已截断</span> : null}
          </div>
          <h2>{String(node.excerpt || `#${node.id}`)}</h2>
          <div className="kchain-dsub mono">{[st, node.createdAt].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="kchain-dnav">
          {prev ? <button type="button" onClick={() => select(prev)}>↑ 上一节点 #{prev.id}</button> : null}
          {next ? <button type="button" onClick={() => select(next)}>↓ 下一节点 #{next.id}</button> : null}
          {path.length ? <button type="button" onClick={() => select(path[path.length - 1]!)}>↰ 父 #{path[path.length - 1]!.id}</button> : null}
          {currentId ? <button type="button" onClick={() => select(findNode(tree!, currentId) || node)}>◎ 当前轮 #{currentId}</button> : null}
        </div>
        {kids.length ? (
          <>
            <div className="kchain-dsec">派生 · {kids.length}</div>
            <div className="kchain-drel">
              {kids.map((c) => (
                <button key={String(c.id)} type="button" className="kchain-drelrow" onClick={() => select(c)}>
                  {renderKind(c, 1)}
                  <span className="mono">#{c.id}</span>
                  <span className="kchain-drelex" title={String(c.excerpt || '')}>{String(c.excerpt || '')}</span>
                  <span>→</span>
                </button>
              ))}
            </div>
          </>
        ) : null}
        {(node.anchor || false) ? (
          <div className="kchain-dacts">
            <button type="button" className="kchain-dact" onClick={() => locateQuote(node, path[path.length - 1] || null)}>定位原文</button>
            <button type="button" className="kchain-dact" onClick={() => openQuote(node, path[path.length - 1] || null)}>引用原文</button>
          </div>
        ) : null}
      </div>
    );
  };

  const treeCount = rows.length;
  const currentRound = tree ? flattenTree(tree).find((n) => n.current)?.round ?? null : null;
  const footText = sub === 'tree'
    ? `缩进上限 ${MAX_DEPTH} · 固定行高 34px`
    : sub === 'map' ? '谱系图 · 分叉点总览' : '详情 · 路径与祖先/后代跳转';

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
            {(['tree', 'map', 'detail'] as SubView[]).map((s) => (
              <button
                key={s}
                type="button"
                className={`kchain-subtab${sub === s ? ' on' : ''}`}
                onClick={() => setSub(s)}
              >
                {s === 'tree' ? '树' : s === 'map' ? '谱系图' : '详情'}
              </button>
            ))}
            <span className="kchain-sp" />
            <button type="button" className="kchain-quick mono" title="定位当前轮" onClick={gotoCurrent}>
              ◎ R{currentRound ?? '·'}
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
              {rows.map(renderRow)}
              {!rows.length ? <div className="pad muted">没有命中的节点</div> : null}
            </div>
          ) : null}
          {sub === 'map' ? renderMap() : null}
          {sub === 'detail' ? renderDetail() : null}
          <div className="kchain-foot">
            <span>{footText}</span>
            <span className="mono">{treeCount} 行 · sel {sel ? `#${sel}` : '—'}</span>
          </div>
        </>
      ) : null}
    </div>
  );
}

function findNode(tree: ChainTreeNode, id: string): ChainTreeNode | null {
  if (String(tree.id) === id) return tree;
  for (const c of tree.children || []) {
    const hit = findNode(c, id);
    if (hit) return hit;
  }
  return null;
}
