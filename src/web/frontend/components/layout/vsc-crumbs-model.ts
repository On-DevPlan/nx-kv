// VS Code 式面包屑的数据模型（纯函数，单测直接吃——#254）。
//
// 三段：**命名空间 → 组/仓库 → 任务**；点任一段弹「同级的其余」：
//   · ns 段下拉 = 其余命名空间（点击 = 侧栏切过去 + 落到它的首个成员页）
//   · 组段下拉 = **该命名空间在左侧边栏里的条目**（组行 + 仓库行，不摊组成员 —— #301）；
//     组行与仓库行**对称**：都是队列（topic）的容器，`›` 展开出的都是队列，队列再展开任务（#302）
//   · 任务段下拉 = 同队列**其余**任务（pending→plan→claimed→done 序）
//
// 数据口径（都不新增后端字段）：
//   · 命名空间 = prefs.namespaces（纯 UI 分区；items 键 'board:<id>' | '<仓库key>'）
//   · 组 = ns items 里的 'board:<id>'（与侧栏同一份条目；成员仓库不展开成行 —— #301）
//   · 仓库 / 队列 = 侧栏的仓库行 + 它的本机队列（topic）；cwd 取 topic.cwd（复制寻址用）
//   · 未分组 = 不在任何 ns items 里的队列（伪分区，不进下拉的「其余」里）
//   · 复制两路固定分工（#302，不再走偏好开关）：路径钮 = 原始寻址「cwd #任务号」；
//     复制钮 / 下拉任务条目 = 访问提示词（CLI 指令块）——提示词自检：这条正是
//     所在队列 get 会领到的队首可领任务时省掉 show（get 的返回自带原文）。
import { findGroupTask } from '../../modules/board/board-view.js';
import type { AppRoute, BoardRow, LocalTask, LocalTopic, Prefs, RepoData } from '../../types.js';

// 兄弟模块类型桥：board-view 尚未类型化（与 crumbs.ts 同一款桥），按真实契约收窄。
const findGroupTaskBridge = findGroupTask as unknown as (
  rows: LocalTopic[],
  boards: BoardRow[],
  groupKey: string | undefined,
  taskId: string | number,
) => { board?: BoardRow | null; topic?: LocalTopic | null; taskRow?: LocalTask | null };

/** 同级下拉的一项：hash 直跳；nsId 特殊（先切侧栏命名空间再落它的首个成员页）。
    taskId = 任务段下拉的任务条目（#261：hover 双按钮用——复制该任务路径 / 旁路预览）。
    children = 面板内的下一层（#294/#302）：**组 / 仓库 → 队列，队列 → 该队列的任务**，
    点击落各自那一层的页面（组页 / 目录页 / 任务页）。
    preview = #297：任务行 hover 时浮出的预览卡片数据（标题 / 摘要 / 状态 / 时间）。 */
export interface VscSibling {
  label: string;
  hash: string;
  nsId?: string;
  taskId?: string;
  note?: string;
  /** 行首图标（命名空间项用 flow）：图标表类别、文字说名字 */
  iconName?: string;
  /** 该目录队列的 key（判断「是不是当前队列」用——只有当前队列能旁路预览原文） */
  topicKey?: string;
  /** 该行对应的仓库 key（#301：同一仓库只留一行，当前仓库不出现在自己的同级里） */
  repoKey?: string;
  /** 子项的复制寻址：跨目录时不能借 trail.cwd，各自带自己的 cwd / 目录名 */
  cwd?: string;
  dirName?: string;
  /** 复制提示词的自检：这条正是所在队列 get 会领到的队首可领任务 → 提示词省 show */
  claimable?: boolean;
  /** 该行展开出的下一层（组/仓库 → 队列；队列 → 任务）：点 › 在面板内缩进列出 */
  children?: VscSibling[];
  /** 任务行的预览载荷（#297 Hover Card；容器 / 队列行没有） */
  preview?: TaskPreview;
}

/** 任务预览卡的内容（#297）：只放展示所需的纯数据，渲染交给组件。 */
export interface TaskPreview {
  id: string;
  /** 标题：首个 markdown 标题，没有就用首行 */
  title: string;
  /** 正文全文（已去 markdown 标记，换行保留；卡片内滚动阅读） */
  excerpt: string;
  status: string;
  /** 状态中文（待领取 / 草稿 / 进行中 / 已完成），未知态回落原始 status */
  statusLabel: string;
  createdAt: string;
  doneAt: string;
  round: number;
  /** 正文内嵌图片数（![](...) 的个数）——卡片只报数，不拉附件 */
  images: number;
}

/** 面包屑一段。 */
export interface VscSegment {
  kind: 'ns' | 'owner' | 'task';
  label: string;
  siblings: VscSibling[];
}


/** vscTrailOf 的返回面（组件渲染 + 复制寻址都要用）。 */
export interface VscTrail {
  segments: VscSegment[];
  topicKey: string;
  dirName: string;
  cwd: string;
  /** '' = 目录页本身（没有任务段） */
  taskId: string;
  /** get 将领到的队首可领任务号（'' = 没有）：复制提示词据此自检——当前任务正是它就省 show */
  claimNextId: string;
  /** 组锚定路由的看板 id（#/group/<id>?task= 深链保持锚定） */
  boardId: string;
  isGroup: boolean;
}

/** 任务下拉里的状态后缀（pending 是默认态，不加后缀）。 */
function statusNote(t: LocalTask): string {
  if (t.status === 'done') return '（已完成）';
  if (t.status === 'claimed') return '（已领取）';
  if (t.status === 'plan') return '（草稿）';
  return '';
}

const STATUS_ORDER: Record<string, number> = { pending: 0, plan: 1, claimed: 2, done: 3 };

/** 同队列任务排序：状态序（pending 最前），done 内按完成时间倒序。 */
function sortTasks(list: LocalTask[]): LocalTask[] {
  return [...list].sort((a, b) => {
    const d = (STATUS_ORDER[String(a.status)] ?? 9) - (STATUS_ORDER[String(b.status)] ?? 9);
    if (d !== 0) return d;
    if (a.status === 'done' && b.status === 'done') {
      return String(b.doneAt || '').localeCompare(String(a.doneAt || ''));
    }
    return 0;
  });
}

const STATUS_LABEL: Record<string, string> = {
  pending: '待领取',
  plan: '草稿',
  claimed: '进行中',
  done: '已完成',
};

/**
 * markdown → 近似纯文本（#297 摘要用）：保留换行与文字，去掉标记本身。
 * 图片退化成 `[图:名字]`（原文里的图片是附件引用，卡片不拉图，只留占位）。
 */
export function taskPlainText(src: unknown): string {
  let text = String(src ?? '').replace(/\r\n?/g, '\n');
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  text = text.replace(/```[^\n]*\n?/g, '');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_m, name: string) => {
    // 图名当占位，但别让一长串文件名独占一行
    const n = String(name || '').trim();
    return n ? `[图:${n.length > 16 ? n.slice(0, 16) + '…' : n}]` : '[图]';
  });
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/<\/?[a-zA-Z][^>]*>/g, '');
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/^\s{0,3}>\s?/gm, '');
  text = text.replace(/^\s{0,3}[-*+]\s+\[[ xX]\]\s*/gm, '');
  text = text.replace(/^\s{0,3}[-*+]\s+/gm, '');
  text = text.replace(/^\s{0,3}\d+[.)]\s+/gm, '');
  text = text.replace(/^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/gm, ''); // 表格分隔行
  text = text.replace(/^\s*[-*_]{3,}\s*$/gm, '');
  text = text.replace(/`{1,3}/g, '');
  text = text.replace(/(\*\*|__)([\s\S]*?)\1/g, '$2');
  text = text.replace(/~~([\s\S]*?)~~/g, '$1');
  text = text
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/g, '').replace(/^[ \t]+/, ''))
    .join('\n');
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

/** 拆出标题（首个 markdown 标题行；没有就用首个非空行）与「剩下的正文」。 */
function splitTitle(raw: string): { title: string; rest: string } {
  const text = raw.replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = (lines[i] ?? '').match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (m) {
      return {
        title: taskPlainText(m[1]).slice(0, 80),
        rest: [...lines.slice(0, i), ...lines.slice(i + 1)].join('\n'),
      };
    }
  }
  const idx = lines.findIndex((l) => l.trim() !== '');
  if (idx < 0) return { title: '', rest: '' };
  return {
    title: taskPlainText(lines[idx]).slice(0, 80),
    rest: [...lines.slice(0, idx), ...lines.slice(idx + 1)].join('\n'),
  };
}

/**
 * 任务 → 预览卡数据（#297）。纯函数：卡片只吃这份结果，不自己碰正文。
 *
 * 默认给**整篇**正文（#298：卡片内可滚动看全文，不再按字数截断）——卡片有
 * `max-height` + 正文区 `overflow-y:auto` 兜着，长任务只是让正文里多出滚动条。
 * `maxLen` 仍保留给「只要开头几行」的调用方做硬上限。
 */
export function taskPreviewOf(t: LocalTask | null | undefined, maxLen = Infinity): TaskPreview | null {
  if (!t || t.id == null) return null;
  const raw = String(t.text ?? '');
  const { title, rest } = splitTitle(raw);
  const plain = taskPlainText(rest);
  return {
    id: String(t.id),
    title,
    excerpt: plain.length > maxLen ? plain.slice(0, maxLen).trimEnd() : plain,
    status: String(t.status || ''),
    statusLabel: STATUS_LABEL[String(t.status || '')] || String(t.status || ''),
    createdAt: String(t.createdAt || ''),
    doneAt: String(t.doneAt || t.completedAt || ''),
    round: Number(t.round) > 0 ? Number(t.round) : 1,
    images: (raw.match(/!\[/g) || []).length,
  };
}

/**
 * 一条队列 → 任务条目（`#id` + 状态后缀），`anchor` 是任务页路由前缀
 * （`#/dir/<key>` 或 `#/group/<id>`；点击后拼 `?task=`）。
 *
 * #294/#295：任务段下拉与**目录行展开的子层**共用这一份口径——软删 / 迁出过滤、
 * 状态序、上限 cap（下拉里不做分页，超长靠容器内滚）。
 */
export function taskSiblingsOf(
  topic: LocalTopic | null | undefined,
  anchor: string,
  opts: { excludeId?: string; cap?: number } = {}
): VscSibling[] {
  if (!topic || !topic.key) return [];
  const excludeId = String(opts.excludeId || '');
  const cap = opts.cap ?? 40;
  const topicKey = String(topic.key);
  const cwd = String(topic.cwd || '');
  const dirName = String(topic.name || topic.key);
  const list = sortTasks(
    ((topic.tasks || []) as LocalTask[]).filter(
      (t) => t && !t.deletedAt && !t.migratedTo && String(t.id) !== excludeId
    )
  );
  // 复制提示词的自检锚点：队列里 get 会领到的那条 = 数组序第一条「可领」的 pending
  // （服务端每行都带 ready，与领取的 findFirstReadyPending 同一份判定；ready 缺省按无依赖看）。
  const firstReadyId = String((list.find((t) => t.status === 'pending' && t.ready !== false) || {}).id ?? '');
  return list.slice(0, cap).map((t) => ({
    label: '#' + String(t.id) + statusNote(t),
    hash: anchor + '?task=' + encodeURIComponent(String(t.id)),
    taskId: String(t.id),
    topicKey,
    cwd,
    dirName,
    claimable: String(t.id) === firstReadyId,
    preview: taskPreviewOf(t) ?? undefined,
  }));
}

/** ns items → 可打开目录队列（board 成员展开 + 仓库直挂；按 topicKey 去重，保持 items 序）。 */
export function nsDirsOf(ns: { items?: string[] } | null | undefined, rows: LocalTopic[], boards: BoardRow[]): LocalTopic[] {
  const topicByRepoKey = new Map<string, LocalTopic>();
  for (const t of rows || []) {
    const k = t && t.repo && t.repo.key ? String(t.repo.key) : '';
    if (k && !topicByRepoKey.has(k)) topicByRepoKey.set(k, t);
  }
  const out: LocalTopic[] = [];
  const seen = new Set<string>();
  const push = (t: LocalTopic | undefined) => {
    if (!t || !t.key || seen.has(t.key)) return;
    seen.add(t.key);
    out.push(t);
  };
  for (const k of (ns && Array.isArray(ns.items) ? ns.items : [])) {
    if (k.startsWith('board:')) {
      const b = boards.find((x) => x && x.id === k.slice(6));
      for (const m of (b && Array.isArray(b.repos) ? b.repos : []) as Array<{ key?: string }>) {
        if (m && m.key) push(topicByRepoKey.get(String(m.key)));
      }
    } else {
      push(topicByRepoKey.get(k));
    }
  }
  return out;
}

/** 未分组队列 = 不落在任何 ns item 里的队列（nsDirsOf 的补集）。 */
function ungroupedDirs(rows: LocalTopic[], boards: BoardRow[], nsList: Array<{ items?: string[] }>): LocalTopic[] {
  const claimed = new Set<string>();
  for (const ns of nsList) {
    for (const t of nsDirsOf(ns, rows, boards)) claimed.add(t.key);
  }
  return (rows || []).filter((t) => t && t.key && !claimed.has(t.key));
}

/**
 * 命名空间条目（#301/#302）——**与左侧边栏同一份清单**。
 *
 * 侧栏的命名空间视图只渲染 `ns.items` 本身：`board:<id>` 渲染成**组行**（不铺成员），
 * 仓库 key 渲染成**仓库行**。面包屑段 2 曾经把组展开成成员仓库，于是用户口径里的
 * 「命名空间里的组」整层消失、只剩一堆 repo（#301 截图：侧栏有 wrapper-sys，
 * 面板里只有 hcen-cloud-wrapper*）。
 *
 * #302 口径：**组与仓库对称**——两者都是「队列（topic）的容器」，子层都是队列：
 *   · 组行   → 子层 = 成员仓库的队列
 *   · 仓库行 → 子层 = 该仓库自己的队列（单条时融合成队列行本身，不必多点一层）
 * 队列行再 `›` 展开自己的任务（#294 不变）。
 */
export interface VscNsEntry {
  kind: 'board' | 'dir';
  label: string;
  hash: string;
  boardId?: string;
  board?: BoardRow;
  repoKey?: string;
  repoName?: string;
  /** 该条目的队列（组行 = 成员仓库的队列；仓库行 = 自己的队列） */
  queues: LocalTopic[];
}

/** 命名空间 → 条目清单（与侧栏对齐；items 序，按 hash / 仓库去重）。 */
export function nsEntriesOf(
  ns: { items?: string[] } | null | undefined,
  rows: LocalTopic[],
  repoData: Partial<RepoData> = {}
): VscNsEntry[] {
  const boards = repoData.boards || [];
  const repos = repoData.repos || [];
  const queuesByRepoKey = new Map<string, LocalTopic[]>();
  for (const t of rows || []) {
    const k = t && t.repo && t.repo.key ? String(t.repo.key) : '';
    if (!k) continue;
    const bucket = queuesByRepoKey.get(k);
    if (bucket) bucket.push(t);
    else queuesByRepoKey.set(k, [t]);
  }
  const repoNameOf = (key: string, fallback: string): string => {
    const r = repos.find((x) => x && String(x.key) === key);
    return r ? String(r.name || key) : fallback;
  };
  const out: VscNsEntry[] = [];
  const seen = new Set<string>();
  for (const k of (ns && Array.isArray(ns.items) ? ns.items : [])) {
    const key = String(k || '');
    if (!key) continue;
    if (key.startsWith('board:')) {
      const id = key.slice(6);
      const b = boards.find((x) => x && String(x.id) === id);
      if (!b) continue;
      const hash = '#/group/' + encodeURIComponent(id);
      if (seen.has(hash)) continue;
      seen.add(hash);
      // 组行的子层 = 成员仓库的队列（与「仓库 → 队列」同构，#302）
      const queues: LocalTopic[] = [];
      for (const m of (Array.isArray(b.repos) ? b.repos : []) as Array<{ key?: string }>) {
        const mk = m && m.key ? String(m.key) : '';
        if (!mk) continue;
        for (const t of queuesByRepoKey.get(mk) || []) if (t && t.key) queues.push(t);
      }
      out.push({ kind: 'board', label: String(b.name || id), hash, boardId: id, board: b, queues });
      continue;
    }
    const queues = (queuesByRepoKey.get(key) || []).filter((t) => t && t.key);
    // 单队列仓库：这一行**就是**那条队列（点行跳队列，点 › 展开任务）
    if (queues.length === 1) {
      const t = queues[0]!;
      const hash = '#/dir/' + encodeURIComponent(String(t.key));
      if (seen.has(hash)) continue;
      seen.add(hash);
      out.push({
        kind: 'dir',
        label: String(t.name || t.key),
        hash,
        repoKey: key,
        repoName: repoNameOf(key, String(t.name || key)),
        queues,
      });
      continue;
    }
    // 0 条（登记了没队列）或多条（容器行）：hash 空 = 点行就地展开，不做跳转
    if (seen.has('repo:' + key)) continue;
    // 没有队列时只认「登记过的仓库」（与侧栏同一份清单）；条目里挂了个已删仓库就不出这行
    if (!queues.length && !repos.some((r) => r && String(r.key) === key)) continue;
    seen.add('repo:' + key);
    out.push({
      kind: 'dir',
      label: repoNameOf(key, queues[0] ? String(queues[0].name || key) : key),
      hash: '',
      repoKey: key,
      queues,
    });
  }
  return out;
}

/** 命名空间 → 落点路由：**items 序第一个能打开的条目**（组行 → 组页，仓库行 → 它的队列页）。 */
export function nsFirstTargetOf(ns: { items?: string[] } | null | undefined, rows: LocalTopic[], boards: BoardRow[]): string {
  for (const e of nsEntriesOf(ns, rows, { boards })) {
    if (e.hash) return e.hash;
    // 容器行（多队列仓库）自己没有落点，就落它的第一条队列
    const t = e.queues[0];
    if (t && t.key) return '#/dir/' + encodeURIComponent(String(t.key));
  }
  return '';
}

/**
 * 路由 → VS Code 式三段面包屑（含每段同级清单）。
 * 非任务路由（无队列可锚定）返回 null——那些页面继续用旧 RouteBreadcrumb。
 */
export function vscTrailOf(
  route: Partial<AppRoute> | null | undefined,
  rows: LocalTopic[] = [],
  repoData: Partial<RepoData> = {},
  prefs: Partial<Prefs> = {}
): VscTrail | null {
  if (!route || !route.view) return null;
  const isGroup = route.view === 'group';
  const isDir = route.view === 'dir';
  if (!isGroup && !isDir) return null;

  const boards = repoData.boards || [];
  const nsList: Array<{ id: string; name?: string; items?: string[] }> = Array.isArray(prefs.namespaces)
    ? prefs.namespaces
    : [];

  // 定位当前队列 / 看板 / 任务（组锚定路由走 findGroupTask 同一套寻址）
  let topic: LocalTopic | null | undefined = null;
  let board: BoardRow | null = null;
  let taskRow: LocalTask | null = null;
  if (isGroup) {
    const g = findGroupTaskBridge(rows, boards, route.key, route.task == null ? '' : route.task) || {};
    board = g.board || null;
    topic = g.topic || null;
    taskRow = g.taskRow || null;
  } else {
    topic = (rows || []).find((r) => r && r.key === route.key) || null;
    if (topic && route.task) {
      taskRow = (topic.tasks || []).find((t) => t && String(t.id) === String(route.task)) || null;
    }
    const rb = (topic && topic.repo && Array.isArray(topic.repo.boards) ? topic.repo.boards : []) as Array<{ id?: string }>;
    if (rb.length && rb[0] && rb[0].id) {
      board = boards.find((b) => b && b.id === rb[0]!.id) || null;
    }
  }
  if (!topic || !topic.key) return null; // 没有队列就没有路径可画（NotFound 页自己有提示）

  const repoKey = topic.repo && topic.repo.key ? String(topic.repo.key) : '';
  const taskId = route.task ? String(route.task) : '';

  // 命名空间：items 命中 repoKey 或 'board:<boardId>'
  const inNs = (ns: { items?: string[] }): boolean => {
    const items = Array.isArray(ns.items) ? ns.items : [];
    return items.includes(repoKey) || (!!board && items.includes('board:' + String(board.id)));
  };
  const ns = nsList.find(inNs) || null;

  // ── 段 1：命名空间（下拉 = 其余 ns，点击先切侧栏再落成员页）──
  const nsSiblings: VscSibling[] = nsList
    .filter((n) => !ns || n.id !== ns.id)
    .map((n) => ({ label: String(n.name || n.id), hash: '', nsId: n.id, iconName: 'flow' }));

  // ── 段 2：组 / 仓库（#301：清单 = **侧栏该命名空间的条目**，不把组摊成成员仓库）──
  // #302：组与仓库**对称**——两者都是队列的容器，`›` 展开出的都是队列行；队列行再 `›`
  // 展开自己的任务。单队列仓库融合成队列行（不插一档只看一次的中间层）。
  const entries: VscNsEntry[] = ns
    ? nsEntriesOf(ns, rows, repoData)
    : ungroupedDirs(rows, boards, nsList).map((t) => ({
        kind: 'dir' as const,
        label: String(t.name || t.key),
        hash: '#/dir/' + encodeURIComponent(String(t.key)),
        repoKey: t.repo && t.repo.key ? String(t.repo.key) : '',
        queues: [t],
      }));

  // 当前条目：组锚定路由 = 组行；目录路由 = 队列行（**永远显示队列名**，不拿组名顶替——
  // 侧栏高亮的也是这一行，面包屑三段就是 ns → topic → task，与用户口径一致）。
  const currentHash = isGroup && board ? '#/group/' + encodeURIComponent(String(board.id)) : '#/dir/' + encodeURIComponent(String(topic.key));

  // 队列 → 面板行：点行跳该队列，点 › 展开任务（#294 口径不变）
  // `isCurrent`：这一条就是当前所在队列（在组子层里出现时标出来，方便定位「我在哪」）
  const queueRowOf = (t: LocalTopic, isCurrent = false): VscSibling => {
    const key = String(t.key);
    const hash = '#/dir/' + encodeURIComponent(key);
    const label = String(t.name || key);
    const repoName = t.repo && t.repo.name ? String(t.repo.name) : '';
    const kids = taskSiblingsOf(t, hash, { cap: 30 });
    const sib: VscSibling = {
      label,
      hash,
      topicKey: key,
      repoKey: t.repo && t.repo.key ? String(t.repo.key) : '',
      cwd: String(t.cwd || ''),
      dirName: label,
    };
    // 组里的队列来自不同仓库，名字撞车时用仓库名区分；当前队列额外标一下
    const note = [repoName && repoName !== label ? repoName : '', isCurrent ? '（当前）' : ''].filter(Boolean).join(' ');
    if (note) sib.note = note;
    if (kids.length) sib.children = kids;
    return sib;
  };

  const siblingOf = (e: VscNsEntry): VscSibling => {
    const queues = e.queues.filter((t) => t && t.key);
    const isCur = (t: LocalTopic) => !isGroup && String(t.key) === String(topic!.key);

    if (e.kind === 'board') {
      const kids = queues.map((t) => queueRowOf(t, isCur(t)));
      const sib: VscSibling = { label: e.label, hash: e.hash, iconName: 'board' };
      if (kids.length) sib.children = kids;
      else sib.note = '（无队列）';
      return sib;
    }
    // 单队列仓库 = 队列行本身
    if (e.queues.length === 1 && e.hash) return queueRowOf(e.queues[0]!);
    if (queues.length) {
      const sib: VscSibling = { label: e.label, hash: '', repoKey: e.repoKey || '', note: `${queues.length} 条队列` };
      sib.children = queues.map((t) => queueRowOf(t, isCur(t)));
      return sib;
    }
    return { label: e.label, hash: '', repoKey: e.repoKey || '', note: '（无队列）' };
  };

  const ownerSiblings: VscSibling[] = entries
    // 自己那一行不列（组路由排除组行、目录路由排除队列行）
    .filter((e) => !(e.hash && e.hash === currentHash))
    // 同一个仓库只留一行：多条队列 / 换过 key 时，也不会把「当前仓库」当成别的目录列出来
    .filter((e) => !(!isGroup && e.kind === 'dir' && !!repoKey && e.repoKey === repoKey))
    .map(siblingOf);

  // ── 段 3：任务；下拉 = 同队列其余任务 ──
  const taskSiblings: VscSibling[] = [];
  if (route.task) {
    const anchor = isGroup && board ? '#/group/' + encodeURIComponent(String(board.id)) : '#/dir/' + encodeURIComponent(String(topic.key));
    taskSiblings.push(...taskSiblingsOf(topic, anchor, { excludeId: taskId }));
  }

  const segments: VscSegment[] = [
    { kind: 'ns', label: ns ? String(ns.name || ns.id) : '未分组', siblings: nsSiblings },
    {
      kind: 'owner',
      label: isGroup && board ? String(board.name) : String(topic.name || topic.key),
      siblings: ownerSiblings,
    },
  ];
  if (route.task) {
    const label = '#' + (taskRow ? String(taskRow.id) : taskId);
    segments.push({ kind: 'task', label, siblings: taskSiblings });
  }

  // 复制提示词的自检锚点：get 实际会领到的那条 = 数组序第一条可领 pending
  // （服务端每行带 ready，与领取判定同源；ready 缺省按无依赖看）。
  const claimNext = (topic.tasks || []).find(
    (t) => t && !t.deletedAt && !t.migratedTo && t.status === 'pending' && t.ready !== false
  );

  return {
    segments,
    topicKey: String(topic.key),
    dirName: String(topic.name || topic.key),
    cwd: String(topic.cwd || ''),
    taskId,
    claimNextId: claimNext ? String(claimNext.id) : '',
    boardId: board ? String(board.id) : '',
    isGroup,
  };
}

/**
 * 单个任务的复制载荷（#261 下拉条目 hover 复制用）——**访问提示词**（可直接执行的 CLI 指令块）。
 * 自检（#302）：`claimable` = 这条正是所在队列 get 会领到的队首可领任务——get 的返回本身就带
 * 原文，show 纯属多余，直接省掉；其余任务仍先 show 定位再 get。无任务号时退回基础寻址。
 */
export function taskCopyPayload(cwd: string, dirName: string, taskId: string, claimable = false): string {
  const base = cwd || dirName;
  if (!taskId) return base;
  const lines = [`任务 #${taskId} 在队列「${dirName}」（cwd：${base}）`];
  if (!claimable) lines.push(`查看：nx-kv localtask show --id ${taskId} --cwd "${base}" --json`);
  lines.push(`领取处理：nx-kv localtask get --cwd "${base}" --json`);
  return lines.join('\n');
}

/** 复制钮的载荷（#302 固定提示词态，不再走偏好开关）——当前任务正巧是队首可领时自动省 show。 */
export function copyPayloadOf(trail: VscTrail): string {
  return taskCopyPayload(trail.cwd, trail.dirName, trail.taskId, !!trail.taskId && trail.taskId === trail.claimNextId);
}

/**
 * 本地路径段（面包屑后面那段 `D:\…`）的复制载荷：#294 验收——「复制按钮把序号也复制一下」。
 * 路径钮始终给**原始寻址**（路径 + 任务号）——它在这条顶条上的语义就是「把这一行地址带走」；
 * 提示词由复制钮承担（#302：两路固定分工，路径 = 地址加任务号，复制钮 = CLI 提示词）。
 */
export function pathCopyPayload(trail: VscTrail | null | undefined): string {
  const base = String((trail && trail.cwd) || (trail && trail.dirName) || '');
  const id = String((trail && trail.taskId) || '');
  return id ? base + ' #' + id : base;
}
