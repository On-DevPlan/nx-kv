// @ 引用选择面板（#108 / #248）：圆角下拉 + 搜索框，候选 = 当前主题的任务 + 文档 + 其余附件。
//
// 任务按当前主题搜；文档空查询取归属视图（仓库 / 组），输入关键字改搜全局文档库（标题 + desc）；
// 附件沿用面板清单。选中后由调用方插入标准附件引用语法（shared/attach.js 口径），正文保存时
// syncTaskAttachments / syncRefAttachments 把引用落成 inline 关系——与图片同一路径。
//
// 状态机（取数 / 过滤 / 键盘）在 useAttachPicker；本组件只做渲染与弹窗。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { MouseEvent as ReactMouseEvent } from 'react';
import {
  endpointOf,
  loadAllDocs,
  loadAllRepos,
  loadScopeDocs,
  normAttachment,
  searchTopicTasks,
} from './attach-common.js';
import type {
  Attachment,
  AttachAllow,
  AttachHostKind,
  AttachHostRef,
  DocOption,
  MentionScope,
  RepoOption,
  TaskOption,
  TaskSearchRow,
} from './attach-common.js';
import {
  buildMentionItems,
  docPoolForQuery,
  highlightParts,
  MENTION_SECTION_LABEL,
  taskStatusLabel,
} from '../../../modules/md/attach-picker-model.js';
import type { MentionItem, MentionKind } from '../../../modules/md/attach-picker-model.js';
import { tasksForScope } from '../../../modules/md/mention-scope.js';
import AttachModal from './attach-modal.jsx';
import { useApp } from '../../../app-context.jsx';

/** 附件清单的取数描述（可带 allow / taskOptions / scope 供引用搜索用）。 */
export interface AttachHost extends AttachHostRef {
  host?: AttachHostKind;
  allow?: AttachAllow;
  /** 当前主题的任务（带 taskId = 全局行 id / topicKey）；缺省时从 scope + 面板快照推导 */
  taskOptions?: TaskOption[];
  docOptions?: DocOption[] | null;
  /** @ 搜索范围：主题 / 仓库 / 组 */
  scope?: MentionScope;
  /** 点条目尾部的「跳转」：打开任务页 / 文档页 */
  onOpenTask?: (topicKey: string, seq: number) => void;
  onOpenDoc?: (refId: string) => void;
}

/** @ 面板的开合态（坐标是视口坐标，portal 到 body 后按 fixed 用）。 */
export interface AttachPickerMenu {
  index: number;
  at: number;
  caret: number;
  x: number;
  y: number;
  query: string;
  active: number;
  loading: boolean;
  error: string;
}

/** 插入请求：调用方做正文替换（块内替换）。 */
export interface AttachInsert {
  index: number;
  embed: string;
  at: number;
  caret: number;
}

const clampMenu = (x: number, y: number) => ({
  x: Math.min(window.innerWidth - 380, Math.max(8, x)),
  y: Math.min(window.innerHeight - 420, Math.max(8, y)),
});

/** @ 面板里最多显示的任务条数（取最新 N 条，不做分页）。 */
const TASK_LIMIT = 6;

/**
 * @ 引用面板的状态机：取数（附件 + 主题文档）、过滤、键盘都收在这里。
 */
export function useAttachPicker({
  host,
  itemsOverride = null,
  onInsert,
}: {
  host?: AttachHost | null;
  itemsOverride?: Attachment[] | null;
  onInsert: (req: AttachInsert) => void;
}) {
  const app = useApp();
  const [menu, setMenu] = useState<AttachPickerMenu | null>(null);
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [attsLoaded, setAttsLoaded] = useState(false);
  const [docs, setDocs] = useState<DocOption[]>([]);
  const [allDocs, setAllDocs] = useState<DocOption[]>([]);
  const [repos, setRepos] = useState<RepoOption[]>([]);
  // 任务搜索走服务端 SQL（关键字 + 分页 + 最新排序）；无 topicKey（组域）时退回本地候选。
  const [taskRows, setTaskRows] = useState<TaskSearchRow[]>([]);
  const [taskTotal, setTaskTotal] = useState(0);
  const [taskLoading, setTaskLoading] = useState(false);
  const [taskFailed, setTaskFailed] = useState(false);
  const searchSeq = useRef(0);
  const menuOpenRef = useRef(false);
  const overrideRef = useRef<Attachment[] | null>(itemsOverride);
  overrideRef.current = itemsOverride;

  // host 是对象 prop（每次渲染新对象）——依赖用序列化后的身份字段
  const hostKey = host
    ? JSON.stringify({ h: host.host, id: host.hostId, k: host.hostKey, c: host.hostCwd, r: host.refId })
    : '';
  const scopeKey = host?.scope ? JSON.stringify(host.scope) : '';
  const searchKey = host?.scope?.topicKey || '';
  const menuOpen = !!menu;

  // 关键字变化 → 180ms 防抖 + 序号防竞态；空关键字也查（最新 8 条）。
  useEffect(() => {
    if (!menuOpen || !searchKey) {
      setTaskRows([]);
      setTaskTotal(0);
      setTaskFailed(false);
      setTaskLoading(false);
      return undefined;
    }
    const seq = ++searchSeq.current;
    setTaskLoading(true);
    const timer = setTimeout(() => {
      searchTopicTasks(searchKey, menu?.query || '', TASK_LIMIT)
        .then((r) => {
          if (seq !== searchSeq.current) return;
          setTaskRows(r.tasks || []);
          setTaskTotal(Number(r.total) || 0);
          setTaskFailed(false);
        })
        .catch(() => {
          if (seq !== searchSeq.current) return;
          setTaskRows([]);
          setTaskTotal(0);
          setTaskFailed(true);
        })
        .finally(() => { if (seq === searchSeq.current) setTaskLoading(false); });
    }, 180);
    return () => clearTimeout(timer);
  }, [menuOpen, menu?.query, searchKey]);

  const loadAtts = useCallback(async () => {
    if (!host) {
      setAtts(overrideRef.current || []);
      setAttsLoaded(true);
      setMenu((cur) => (cur ? { ...cur, loading: false, error: '' } : cur));
      return;
    }
    try {
      const r = await endpointOf(host.host, host).list();
      setAtts(r.attachments || []);
      setAttsLoaded(true);
      setMenu((cur) => (cur ? { ...cur, loading: false, error: '' } : cur));
    } catch (e) {
      setAtts([]);
      setAttsLoaded(false);
      setMenu((cur) => (cur ? { ...cur, loading: false, error: String((e as Error).message || e) } : cur));
    }
    // eslint 无 exhaustive-deps：host 每次渲染都是新对象，依赖用 hostKey
  }, [hostKey]);

  const loadDocs = useCallback(async () => {
    try {
      if (host?.docOptions) setDocs(host.docOptions);
      else if (host?.scope) setDocs(await loadScopeDocs(host.scope));
      else setDocs([]);
    } catch {
      setDocs([]);
    }
    try {
      setAllDocs(await loadAllDocs());
    } catch {
      setAllDocs([]);
    }
  }, [hostKey, scopeKey]);

  const tasksPreFiltered = !!searchKey && !taskFailed;

  const taskPool = useMemo<TaskOption[]>(() => {
    const all: TaskOption[] = tasksPreFiltered
      ? taskRows.map((r) => ({
          id: r.id,
          taskId: r.rowId,
          title: r.title,
          text: r.title,
          status: r.status,
          topicKey: searchKey,
        }))
      : host?.taskOptions?.length
        ? host.taskOptions
        : tasksForScope(
            (app.rows || []) as never,
            ((app.repoData && app.repoData.boards) || []) as never,
            host?.scope,
          );
    const ex = host?.scope?.excludeTaskId;
    // 服务端搜索按「最新 6 条」原样展示；本地候选才排除当前任务（避免自己引用自己）
    if (tasksPreFiltered || ex == null) return all;
    return all.filter((t) => String(t.id) !== String(ex));
  }, [tasksPreFiltered, taskRows, searchKey, hostKey, app.rows, app.repoData, scopeKey]);

  /** 任务分页：把下一页追加到当前结果后面。 */
  const docPool = useMemo<DocOption[]>(() => {
    const scoped = host?.docOptions && host.docOptions.length ? host.docOptions : docs;
    const src = docPoolForQuery(scoped, allDocs, menu?.query || '');
    const ex = host?.scope?.excludeRefId;
    if (ex == null) return src;
    return src.filter((d) => String(d.ref || '').replace(/^ref:/i, '') !== String(ex).replace(/^ref:/i, ''));
  }, [hostKey, docs, allDocs, menu?.query]);

  const attachmentPool = useMemo<Attachment[]>(() => {
    const src = host && attsLoaded ? atts : (itemsOverride || []);
    return src.map(normAttachment);
  }, [hostKey, attsLoaded, atts, itemsOverride]);

  const items = useMemo<MentionItem[]>(
    () => buildMentionItems(
      { tasks: taskPool, repos, docs: docPool, attachments: attachmentPool },
      menu?.query || '',
      { tasks: TASK_LIMIT },
      { tasksPreFiltered },
    ),
    [taskPool, repos, docPool, attachmentPool, menu?.query, tasksPreFiltered],
  );

  const active = items.length ? Math.min(Math.max(0, menu?.active ?? 0), items.length - 1) : 0;

  const open = useCallback((pos: { index: number; at: number; caret: number; x: number; y: number; query?: string }) => {
    const fresh = !menuOpenRef.current;
    menuOpenRef.current = true;
    const xy = clampMenu(pos.x, pos.y);
    setMenu((cur) =>
      cur && cur.index === pos.index
        ? { ...cur, at: pos.at, caret: pos.caret, x: xy.x, y: xy.y, query: pos.query ?? cur.query }
        : {
            index: pos.index, at: pos.at, caret: pos.caret, x: xy.x, y: xy.y,
            query: pos.query || '', active: 0, loading: true, error: '',
          },
    );
    if (fresh) {
      void loadAtts();
      void loadDocs();
      void loadAllRepos().then(setRepos).catch(() => setRepos([]));
    }
  }, [loadAtts, loadDocs]);

  const close = useCallback(() => {
    menuOpenRef.current = false;
    setMenu(null);
  }, []);

  const move = useCallback((delta: number, absolute?: boolean) => {
    setMenu((cur) => {
      if (!cur) return cur;
      const n = items.length;
      if (!n) return cur;
      const next = absolute ? delta : ((cur.active + delta) % n + n) % n;
      return { ...cur, active: next };
    });
  }, [items.length]);

  const setQuery = useCallback((q: string) => {
    setMenu((cur) => (cur ? { ...cur, query: q, active: 0 } : cur));
  }, []);

  const pick = useCallback((item: MentionItem | null | undefined) => {
    const cur = menu;
    menuOpenRef.current = false;
    setMenu(null);
    if (!item || !cur || !item.embed) return;
    onInsert({ index: cur.index, embed: item.embed, at: cur.at, caret: cur.caret });
  }, [menu, onInsert]);

  return {
    menu, items, active, open, close, reload: loadAtts, move, setQuery, pick,
    // 任务搜索（服务端 SQL；只取最新前 6 条）
    taskSearchActive: tasksPreFiltered,
    taskTotal: tasksPreFiltered ? taskTotal : 0,
    taskLoading,
  };
}

interface AttachPickerProps {
  items: MentionItem[];
  query: string;
  onQuery: (q: string) => void;
  active: number;
  onHover: (i: number, absolute?: boolean) => void;
  onPick: (item: MentionItem | null | undefined) => void;
  loading?: boolean;
  error?: string;
  position?: CSSProperties;
  host?: AttachHost | null;
  onReload?: (() => Promise<void> | void) | null;
  onAddFiles?: ((files: File[]) => void) | null;
  /** 任务区是否走服务端搜索（决定段头显示总命中数） */
  taskSearchActive?: boolean;
  taskTotal?: number;
  taskLoading?: boolean;
}

/** 条目 → 可打开的原文目标（任务按主题+seq，文档按 refId）。 */
function targetOf(item: MentionItem): { kind: 'task'; topicKey: string; seq: number } | { kind: 'doc'; refId: string } | null {
  if (item.kind === 'task' && item.task) {
    const seq = Number(item.task.id);
    if (Number.isFinite(seq) && seq > 0) return { kind: 'task', topicKey: String(item.task.topicKey || ''), seq };
    return null;
  }
  if (item.kind === 'doc' && item.doc) {
    const refId = String(item.doc.ref || '').replace(/^ref:/i, '');
    return refId ? { kind: 'doc', refId } : null;
  }
  const a = item.attachment;
  if (a && a.kind === 'task') {
    const seq = Number(a.seq ?? a.targetSeq) || 0;
    return seq ? { kind: 'task', topicKey: String(a.topicKey || ''), seq } : null;
  }
  if (a && a.kind === 'ref') {
    const refId = String(a.refId || '').replace(/^ref:/i, '');
    return refId ? { kind: 'doc', refId } : null;
  }
  return null;
}

function MentionLabel({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightParts(text, query).map((p, i) => (
        p.hit ? <mark key={i} className="mdw-atpick-hit">{p.text}</mark> : <span key={i}>{p.text}</span>
      ))}
    </>
  );
}

const KIND_BADGE: Record<MentionKind, string> = { task: '任', repo: '仓', doc: '文', attachment: '件' };

export default function AttachPicker({
  items,
  query,
  onQuery,
  active,
  onHover,
  onPick,
  loading,
  error,
  position,
  host = null,
  onReload = null,
  onAddFiles = null,
  taskSearchActive = false,
  taskTotal = 0,
  taskLoading = false,
}: AttachPickerProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  // 打开即聚焦搜索框（面板自己接管键盘，↑↓/Enter/Esc 都在输入框上处理）
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // 选中项滚进视野（长列表时）
  useEffect(() => {
    const root = listRef.current;
    if (!root) return;
    root.querySelector('.mdw-atpick-item.on')?.scrollIntoView?.({ block: 'nearest' });
  }, [active, items]);

  // 点面板外关闭（弹窗是独立 portal，不参与）
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest) return;
      if (t.closest('.mdw-atpick') || t.closest('.pp-back')) return;
      onPick(null);
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [onPick]);

  const openTarget = (item: MentionItem) => {
    const target = targetOf(item);
    if (!target) return;
    if (target.kind === 'task') host?.onOpenTask?.(target.topicKey, target.seq);
    else host?.onOpenDoc?.(target.refId);
  };

  const canOpen = (item: MentionItem) => {
    const target = targetOf(item);
    if (!target) return false;
    return target.kind === 'task' ? !!host?.onOpenTask : !!host?.onOpenDoc;
  };

  const pickAt = (e: ReactMouseEvent, item: MentionItem) => {
    e.preventDefault();
    onPick(item);
  };

  const counts = items.reduce<Record<MentionKind, number>>(
    (acc, it) => { acc[it.kind] += 1; return acc; },
    { task: 0, repo: 0, doc: 0, attachment: 0 },
  );
  let lastKind: MentionKind | null = null;

  return createPortal(
    <div className="mdw-atpick" role="dialog" aria-label="引用任务或文档" style={position}>
      <div className="mdw-atpick-search">
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="搜索任务 / 仓库 / 文档 / 附件…"
          aria-label="搜索任务、仓库、文档或附件"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              onHover(e.key === 'ArrowDown' ? 1 : -1);
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              const hit = items[active];
              if (hit) onPick(hit);
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              onPick(null);
            }
          }}
        />
      </div>
      {loading && !items.length ? (
        <div className="mdw-atpick-empty">读取引用…</div>
      ) : error && !items.length ? (
        <div className="mdw-atpick-empty">读取失败：{error}</div>
      ) : taskSearchActive && taskLoading && !items.length ? (
        <div className="mdw-atpick-empty">搜索任务…</div>
      ) : !items.length ? (
        <div className="mdw-atpick-empty">
          {query ? '没有匹配的任务、仓库、文档或附件' : '本主题还没有可引用的任务、仓库或文档'}
        </div>
      ) : (
        <div className="mdw-atpick-list" ref={listRef}>
          {items.map((item, i) => {
            const section = item.kind !== lastKind ? MENTION_SECTION_LABEL[item.kind] : null;
            lastKind = item.kind;
            return (
              <div key={item.key || `${item.kind}-${i}`}>
                {section ? (
                  <div className="mdw-atpick-sec">
                    {section}
                    <span className="mdw-atpick-sec-num">
                      {item.kind === 'task' && taskSearchActive ? taskTotal : counts[item.kind]}
                    </span>
                  </div>
                ) : null}
                <div className="mdw-atpick-row">
                  <button
                    type="button"
                    role="option"
                    aria-selected={i === active}
                    className={`mdw-atpick-item${i === active ? ' on' : ''}`}
                    onMouseEnter={() => onHover(i, true)}
                    onMouseDown={(e) => pickAt(e, item)}
                  >
                    <span className={`mdw-atpick-kind is-${item.kind}`} aria-hidden>{KIND_BADGE[item.kind]}</span>
                    <span className="lab" title={item.label}>
                      <MentionLabel text={item.label} query={query} />
                    </span>
                    {item.already ? <span className="mdw-atpick-tag">已引用</span> : null}
                    {item.kind === 'task' && taskStatusLabel(item.status)
                      ? <span className={`mdw-atpick-status is-${item.status}`}>{taskStatusLabel(item.status)}</span>
                      : null}
                    {item.hint ? <span className="hint" title={item.hint}>{item.hint}</span> : null}
                  </button>
                  {canOpen(item) && (
                    <button
                      type="button"
                      className="mdw-atpick-open"
                      title="打开原文（不插入正文）"
                      aria-label={`打开原文：${item.label}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        openTarget(item);
                      }}
                    >
                      ↗
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="mdw-atpick-foot">
        <span className="mdw-atpick-cap">↑↓ 选择 · Enter 插入正文 · Esc 取消</span>
        <span className="grow" />
        {host ? (
          <button
            type="button"
            className="mdw-atpick-add"
            title="打开附件弹窗：挂到附件区，不写正文"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setAddOpen(true)}
          >
            ＋ 添加附件
          </button>
        ) : onAddFiles ? (
          <button
            type="button"
            className="mdw-atpick-add"
            title="上传本机文件"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => fileRef.current?.click()}
          >
            ＋ 添加附件
          </button>
        ) : null}
      </div>
      {onAddFiles && (
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            // 快照成数组：FileList 是输入框的**活视图**，面板重渲染把它换掉就空了
            const files = Array.from(e.target.files || []);
            if (files.length) onAddFiles(files);
            if (fileRef.current) fileRef.current.value = '';
          }}
        />
      )}
      {host && (
        <AttachModal
          open={addOpen}
          host={host.host}
          hostId={host.hostId}
          hostKey={host.hostKey}
          hostCwd={host.hostCwd}
          refId={host.refId}
          allow={host.allow}
          taskOptions={host.taskOptions}
          docOptions={host.docOptions}
          onClose={() => setAddOpen(false)}
          onDone={async () => {
            await onReload?.();
          }}
        />
      )}
    </div>,
    document.body,
  );
}
