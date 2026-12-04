// VS Code 式面包屑的数据模型（纯函数，单测直接吃——#254）。
//
// 三段：**命名空间 → 队列（topic）→ 任务**；点任一段弹「同级的其余」：
//   · ns 段下拉 = 其余命名空间（点击 = 侧栏切过去 + 落到它的首个成员页）
//   · 队列段下拉 = **该命名空间下的全部 topic**（#309/#311：组也是一条 topic——
//     `board:<id>` 出组行（展开本组任务），仓库条目摊成它的队列行；不识别 repo 容器行）
//   · 任务段下拉 = 同队列**其余**任务（pending→plan→claimed→done 序）
//
// 数据口径（都不新增后端字段）：
//   · 命名空间 = prefs.namespaces（纯 UI 分区；items 键 'board:<id>' | '<仓库key>'）
//   · 组 = items 里的 'board:<id>'，**自身一条 topic**（侧栏组行同样只展开本组任务）；
//     仓库 = 它自己的队列，cwd 取 topic.cwd
//   · 未分组 = 不在任何 ns items 里的队列（伪分区，不进下拉的「其余」里）
//   · 复制两路固定分工：路径钮 = 原始寻址「cwd #任务号」；
//     复制钮 / 下拉任务条目 = 带状态的访问提示词（CLI 指令块）——只有 get 会领到的
//     队首可领任务给 get（返回自带原文），其余只给 show（对非队首发 get 会领错任务）。
import { findGroupTask, taskInBoard } from '../../modules/board/board-view.js';
import type { AppRoute, BoardRow, LocalTask, LocalTopic, Prefs, RepoData } from '../../types.js';
import { taskPreviewOf } from './task-preview.js';
import type { TaskPreview } from './task-preview.js';

// 兄弟模块类型桥：board-view 尚未类型化（与 crumbs.ts 同一款桥），按真实契约收窄。
const findGroupTaskBridge = findGroupTask as unknown as (
  rows: LocalTopic[],
  boards: BoardRow[],
  groupKey: string | undefined,
  taskId: string | number,
) => { board?: BoardRow | null; topic?: LocalTopic | null; taskRow?: LocalTask | null };

/** 同级下拉的一项：hash 直跳；nsId 特殊（先切侧栏命名空间再落它的首个成员页）。
    taskId = 任务段下拉的任务条目（#261：hover 双按钮用——复制该任务路径 / 旁路预览）。
    children = 面板内的下一层（#294/#311）：**组行 → 本组任务，队列行 → 该队列的任务**，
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
  /** get 将领到的队首可领任务号（'' = 没有）：复制提示词据此自检——只有它给 get，其余只给 show */
  claimNextId: string;
  /** 当前任务的状态中文（待领取 / 草稿 / 进行中 / 已完成），复制提示词带状态用 */
  taskStatusLabel: string;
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
function taskOrder(a: LocalTask, b: LocalTask): number {
  const d = (STATUS_ORDER[String(a.status)] ?? 9) - (STATUS_ORDER[String(b.status)] ?? 9);
  if (d !== 0) return d;
  if (a.status === 'done' && b.status === 'done') {
    return String(b.doneAt || '').localeCompare(String(a.doneAt || ''));
  }
  return 0;
}

function sortTasks(list: LocalTask[]): LocalTask[] {
  return [...list].sort(taskOrder);
}

/** 一条队列 → 任务条目（`#id` + 状态后缀），`anchor` 是任务页路由前缀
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

/**
 * 组 → 本组任务条目（#311：组也是一条 topic，`›` 展开口径与队列行同构）。
 *
 * 组任务物理上落在成员项目的队列里（正文 frontmatter.board 指向本组），这里跨成员队列
 * 汇总；每条的 cwd / 队列名取**它自己那条队列**（复制提示词要能直接跑），claimable 也按
 * 各自队列的队首判——`get --cwd` 领的是那条队列的队首，不是"组的"。
 */
export function groupTaskSiblingsOf(
  board: BoardRow | null | undefined,
  rows: LocalTopic[],
  opts: { excludeId?: string; cap?: number } = {}
): VscSibling[] {
  if (!board || !board.id) return [];
  const anchor = '#/group/' + encodeURIComponent(String(board.id));
  const excludeId = String(opts.excludeId || '');
  const cap = opts.cap ?? 30;
  // 成员 key 是**仓库 key**（/api/boards 的 repos[].key），行的桥是 r.repo.key——与 findGroupTask 同一套
  const members = new Set(
    ((board.repos || []) as Array<{ key?: string; id?: string }>)
      .map((m) => m && (m.key || m.id))
      .filter(Boolean)
      .map(String)
  );
  const picks: Array<{ task: LocalTask; topic: LocalTopic; claimable: boolean }> = [];
  for (const topic of rows || []) {
    if (!topic || !topic.key) continue;
    const keys = [topic.repo && topic.repo.key, topic.repo && topic.repo.id, topic.key]
      .filter(Boolean)
      .map(String);
    if (members.size && !keys.some((k) => members.has(k))) continue;
    const list = ((topic.tasks || []) as LocalTask[]).filter((t) => t && !t.deletedAt && !t.migratedTo);
    const head = list.find((t) => t.status === 'pending' && t.ready !== false);
    for (const t of list) {
      if (String(t.id) === excludeId || !taskInBoard(t, board)) continue;
      picks.push({ task: t, topic, claimable: !!head && String(head.id) === String(t.id) });
    }
  }
  return picks
    .sort((a, b) => taskOrder(a.task, b.task))
    .slice(0, cap)
    .map(({ task: t, topic, claimable }) => ({
      label: '#' + String(t.id) + statusNote(t),
      // 组任务来自多个成员队列：行尾标队列名，否则两条 #1 分不清是哪条
      note: String(topic.name || topic.key),
      hash: anchor + '?task=' + encodeURIComponent(String(t.id)),
      taskId: String(t.id),
      topicKey: String(topic.key),
      cwd: String(topic.cwd || ''),
      dirName: String(topic.name || topic.key),
      claimable,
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

/** ns items → 段 2 的行清单（#311）：组本身是一条 topic，仓库条目摊成它的队列。 */
export interface VscOwnerRow {
  kind: 'group' | 'queue';
  /** 组行 = 组名；队列行 = 队列名 */
  label: string;
  /** 组行 = '#/group/<id>'；队列行 = '#/dir/<topicKey>' */
  hash: string;
  boardId?: string;
  board?: BoardRow;
  topic?: LocalTopic;
}

/**
 * 命名空间 → 段 2 行清单（#311 口径）：items 序，逐个条目变成 topic 行。
 *
 * `board:<id>` = **组行（组本身就是一条 topic）+ 它的成员队列**——组行展开本组任务，
 * 成员队列行展开自己的项目任务（与侧栏「组行 + 仓库行」同一份清单）；
 * `<仓库key>` = 该仓库的队列（多队列各一行；没有队列就不出行，不画 repo 容器行）。
 */
export function nsOwnerRowsOf(
  ns: { items?: string[] } | null | undefined,
  rows: LocalTopic[],
  repoData: Partial<RepoData> = {}
): VscOwnerRow[] {
  const boards = repoData.boards || [];
  const queuesByRepoKey = new Map<string, LocalTopic[]>();
  for (const t of rows || []) {
    const k = t && t.repo && t.repo.key ? String(t.repo.key) : '';
    if (!k) continue;
    const bucket = queuesByRepoKey.get(k);
    if (bucket) bucket.push(t);
    else queuesByRepoKey.set(k, [t]);
  }
  const out: VscOwnerRow[] = [];
  const seen = new Set<string>();
  const pushQueues = (repoKeys: string[]) => {
    for (const rk of repoKeys) {
      for (const t of queuesByRepoKey.get(rk) || []) {
        if (!t || !t.key || seen.has('queue:' + String(t.key))) continue;
        seen.add('queue:' + String(t.key));
        out.push({
          kind: 'queue',
          label: String(t.name || t.key),
          hash: '#/dir/' + encodeURIComponent(String(t.key)),
          topic: t,
        });
      }
    }
  };
  for (const k of (ns && Array.isArray(ns.items) ? ns.items : [])) {
    const key = String(k || '');
    if (!key) continue;
    if (key.startsWith('board:')) {
      const id = key.slice(6);
      const b = boards.find((x) => x && String(x.id) === id);
      if (!b || seen.has('group:' + id)) continue;
      seen.add('group:' + id);
      out.push({
        kind: 'group',
        label: String(b.name || id),
        hash: '#/group/' + encodeURIComponent(id),
        boardId: id,
        board: b,
      });
      const memberKeys = (Array.isArray(b.repos) ? b.repos : [])
        .map((m) => (m && m.key ? String(m.key) : ''))
        .filter(Boolean);
      pushQueues(memberKeys);
      continue;
    }
    pushQueues([key]);
  }
  return out;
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

  // ── 段 2：topic（#311：组也是一条 topic——下拉 = 该 ns 的行清单：组行 + 队列行，
  // 每行 `›` 展开自己的任务；不识别 repo 容器行）──
  // 未分组（不在任何 ns）时退回「ns 之外的其余队列」同一套行口径。
  // 当前那条不列进自己的同级：目录路由排它自己，组路由排当前组。
  const queueRowOf = (t: LocalTopic): VscSibling => {
    const key = String(t.key);
    const hash = '#/dir/' + encodeURIComponent(key);
    const label = String(t.name || key);
    const kids = taskSiblingsOf(t, hash, { cap: 30 });
    const sib: VscSibling = {
      label,
      hash,
      topicKey: key,
      repoKey: t.repo && t.repo.key ? String(t.repo.key) : '',
      cwd: String(t.cwd || ''),
      dirName: label,
    };
    if (kids.length) sib.children = kids;
    return sib;
  };

  const groupRowOf = (b: BoardRow): VscSibling => {
    const kids = groupTaskSiblingsOf(b, rows, { cap: 30 });
    const sib: VscSibling = {
      label: String(b.name || b.id),
      hash: '#/group/' + encodeURIComponent(String(b.id)),
      iconName: 'board',
    };
    if (kids.length) sib.children = kids;
    return sib;
  };

  const ownerRows: VscOwnerRow[] = ns
    ? nsOwnerRowsOf(ns, rows, repoData)
    : ungroupedDirs(rows, boards, nsList).map((t) => ({
        kind: 'queue' as const,
        label: String(t.name || t.key),
        hash: '#/dir/' + encodeURIComponent(String(t.key)),
        topic: t,
      }));
  // 当前那条不列进自己的同级：目录路由排它自己，组路由排当前组（任务所在队列不是「当前」）
  const currentQueueKey = isGroup ? '' : String(topic.key);
  const ownerSiblings: VscSibling[] = ownerRows
    .filter((r) =>
      r.kind === 'group'
        ? !(isGroup && board && String(board.id) === String(r.boardId))
        : !!r.topic && String(r.topic.key) !== currentQueueKey
    )
    .map((r) => (r.kind === 'group' ? groupRowOf(r.board!) : queueRowOf(r.topic!)));

  // ── 段 3：任务；下拉 = 同队列其余任务（组路由 = 本组其余任务）──
  const taskSiblings: VscSibling[] = [];
  if (route.task) {
    if (isGroup && board) {
      taskSiblings.push(...groupTaskSiblingsOf(board, rows, { excludeId: taskId }));
    } else {
      taskSiblings.push(...taskSiblingsOf(topic, '#/dir/' + encodeURIComponent(String(topic.key)), { excludeId: taskId }));
    }
  }

  const segments: VscSegment[] = [
    { kind: 'ns', label: ns ? String(ns.name || ns.id) : '未分组', siblings: nsSiblings },
    {
      kind: 'owner',
      // 组路由 = 组名（组也是一条 topic）；目录路由 = 队列名
      label: isGroup && board ? String(board.name || board.id) : String(topic.name || topic.key),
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
    taskStatusLabel: taskRow ? taskPreviewOf(taskRow)?.statusLabel || '' : '',
    boardId: board ? String(board.id) : '',
    isGroup,
  };
}

/**
 * 单个任务的复制载荷（下拉条目 hover 复制 / 顶条复制钮共用）——**访问提示词**（CLI 指令块）。
 * 状态进首行；命令二选一：`claimable` = 这条正是队列 get 会领到的队首可领任务才给 get
 * （get 返回自带原文，无需 show）；其余任务只给 show——对非队首发 get 会领到别的任务，是误导。
 * 无任务号时退回基础寻址。
 */
export function taskCopyPayload(
  cwd: string,
  dirName: string,
  taskId: string,
  claimable = false,
  statusLabel = ''
): string {
  const base = cwd || dirName;
  if (!taskId) return base;
  const status = statusLabel ? `（${statusLabel}）` : '';
  const lines = [`任务 #${taskId}${status} 在队列「${dirName}」（cwd：${base}）`];
  lines.push(
    claimable
      ? `领取处理：nx-kv localtask get --cwd "${base}" --json`
      : `查看：nx-kv localtask show --id ${taskId} --cwd "${base}" --json`
  );
  return lines.join('\n');
}

/** 顶条复制钮载荷：当前任务正是队首可领时给 get，其余只给 show。 */
export function copyPayloadOf(trail: VscTrail): string {
  return taskCopyPayload(
    trail.cwd,
    trail.dirName,
    trail.taskId,
    !!trail.taskId && trail.taskId === trail.claimNextId,
    trail.taskStatusLabel
  );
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
