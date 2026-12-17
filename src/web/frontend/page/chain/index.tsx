// 任务链面板（右侧边栏标签）：链是**导航**不是**内容**，右栏常驻、随主区任务切换自动跟随。
//
// 数据走 GET /api/localtasks/chain（后端 taskChain 的 tree 字段是结构真相：
// 整棵谱系树——根在上、祖先路径 + 兄弟旁支 + 自己的后代都含，防环、限深）。
// 链是**树**：一父约束只保证祖先是一条线，旁支随时分叉（评论 / 旧轮次再反馈）。
//
// 渲染用缩进树而不是 SVG 树图：右栏宽度只有 16%，横向树图必然要左右滚动，
// 缩进树在窄栏里一屏能读完。
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app-context.jsx';
import { getTaskChain } from '../dir/api.js';
import { findGroupTask, findTaskRefByRowId } from '../dir/task-utils.js';
import { queueAnchorJump } from '../dir/task-anchor.js';
import { openBesideMain } from '../../workspace.js';
import { linkLabelOf } from '../../../../shared/links/kinds.js';
import { requestAnchorJump } from '../../modules/md/doc-bus.js';
import type { ChainTreeNode } from '../dir/task-utils.js';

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

interface ChainPanelProps {
  /** 目录页的队列 key（与主区 page 面板同形） */
  dirKey?: string;
  /** 组锚定页的看板 id：任务落在哪个成员队列要在这里解析 */
  groupId?: string;
  task?: string | number;
}

interface RowProps {
  node: ChainTreeNode;
  depth: number;
  /** 父节点 = 这条评论锚定的那条任务（锚的 target 就是它） */
  parent: ChainTreeNode | null;
  onOpen: (node: ChainTreeNode) => void;
  onLocate: (node: ChainTreeNode, parent: ChainTreeNode | null) => void;
  onQuote: (node: ChainTreeNode, parent: ChainTreeNode | null) => void;
}

/** 一个链节点：类型标签 + #id + 状态 + 节选。层级由 `.mdw-chain-kids` 的缩进表达。 */
function ChainRow({ node, depth, parent, onOpen, onLocate, onQuote }: RowProps) {
  const kind = String(node.forkKind || '');
  // 链根的边类型是后端补的 `origin`（视图伪类型），其余走唯一词表
  const lab = kind === 'origin' ? '起点' : kind ? linkLabelOf(kind) : depth === 0 ? '起点' : '';
  const st = STATUS_LAB[String(node.status || '')] || String(node.status || '');
  const dot = STATUS_DOT[String(node.status || '')] || '#8A8F98';
  const title = String(node.excerpt || `#${node.id}`);
  const current = !!node.current;
  const kids = node.children || [];
  // 有锚就说明是带了引文的评论（链尖自己那格的边类型可能为空，不能只看 forkKind）
  const canLocate = !!node.anchor;
  return (
    <li>
      <button
        type="button"
        className={`mdw-chain-card${current ? ' is-current' : ''}${kind === 'comment' ? ' is-comment' : ''}`}
        title={current ? '当前任务（主区正在看这条）' : `在主区打开 #${node.id}`}
        disabled={current || !!node.missing}
        onClick={() => onOpen(node)}
      >
        <span className="mdw-chain-kind">{lab || '—'}</span>
        <span className="mdw-chain-ex">{title}</span>
        <span className="mdw-chain-meta">
          <span className="dot" style={{ background: dot }} />
          #{node.id}
          {st ? ` · ${st}` : ''}
          {node.missing ? ' · 已不在队列' : ''}
          {node.truncated ? ' · 子树过深已截断' : ''}
        </span>
      </button>
      {canLocate ? (
        <div className="mdw-chain-acts">
          <button
            type="button"
            className="mdw-chain-act"
            title="定位到正文里被评论的那一段（必要时先切到被评论的任务）"
            onClick={() => onLocate(node, parent)}
          >
            定位原文
          </button>
          <button
            type="button"
            className="mdw-chain-act"
            title="在右侧并排显示被评论的那一段原文"
            onClick={() => onQuote(node, parent)}
          >
            引用原文
          </button>
        </div>
      ) : null}
      {kids.length > 0 && (
        <ul className="mdw-chain-kids">
          {kids.map((c) => (
            <ChainRow key={`${node.id}:${c.id}`} node={c} depth={depth + 1} parent={node} onOpen={onOpen} onLocate={onLocate} onQuote={onQuote} />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * 任务链面板。
 *
 * 空态分两种：没选任务（主区还没开任务页）、选了但读取失败。
 * 节点点击**只换主区**，右栏保持不动。
 */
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

  useEffect(() => {
    if (!id) {
      setTree(null);
      setErr('');
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setErr('');
    const q = `key=${encodeURIComponent(topicKey || '')}&id=${id}`;
    getTaskChain(q)
      .then((d) => {
        if (cancelled) return;
        setTree((d && d.tree) || null);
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

  return (
    <div className="mdw-chain-panel">
      <div className="mdw-chain-panel-h">
        任务链 <span className="mono">#{id}</span>
      </div>
      {err ? <div className="pad muted">任务链读取失败：{err}</div> : null}
      {!err && loading && !tree ? <div className="pad muted">载入中…</div> : null}
      {!err && !loading && tree ? (
        <ul className="mdw-chain-list">
          <ChainRow node={tree} depth={0} parent={null} onOpen={openNode} onLocate={locateQuote} onQuote={openQuote} />
        </ul>
      ) : null}
      {!err && !loading && !tree ? <div className="pad muted">这条任务还没有链</div> : null}
    </div>
  );
}
