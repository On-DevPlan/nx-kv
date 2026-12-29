// 侧边栏数据模型（纯函数，不碰 DOM/网络）：
//   - rows: 数据行（仓库登记 + 看板 + 本机任务队列的合并）
//   - out: 渲染序的扁平行列表（看板行 + 仓库行交错），搜索过滤后同样适用
//
// **数据源只有一个**：仓库登记（repo）与看板（board）。仓库 = 目录行，看板 = 分组行，
// 归属关系就是看板的成员表；侧边栏只保留**纯 UI 偏好**：排序、隐藏、折叠（显示态，非数据）。
//
// 「可见序 = 渲染序」是键盘导航的前提：↑↓ 走的就是这份扁平序。
import { projectPending, projectClaimed, isPendingRow, isClaimedRow, taskInBoard } from '../../modules/board/board-view.js';
import { sortRecentRows } from './recent-rank.js';
import type { BoardRow, LocalTask, LocalTopic, Prefs, RepoRow } from '../../types.js';

/** 「未分组」区的头行 key（不在 namespaces.items 里的条目落这里；不可重命名/删除） */
export const UNGROUPED_KEY = '__UNGROUPED__';
/** #174/#269：内置 dynamic 视图「运行中」——只显示有任务（待领取 / 正在跑 / 等待中）的
 *  仓库与看板，并默认展开它们的在飞任务。不是落盘分区（不进 namespaces），由下拉框聚焦。 */
export const ACTIVE_KEY = '__ACTIVE__';
/** #179：「全部分区」概览视图（分区头 + 成员平铺，拖动/管理的唯一场所）。默认不是它。 */
export const ALL_KEY = '__ALL__';
/** #180+：内置「全部 topic」视图——所有仓库/分组各出现一次（无分区头、无重复）。 */
export const ALL_TOPICS_KEY = '__ALL_TOPICS__';
/** #275：内置「近期活跃」视图——近 N 天动过任务（创建/更新）的 topic 对应的仓库/分组。
 *  同样不落盘，由下拉框聚焦；窗口天数走 prefs.activeDays（默认 7）。 */
export const RECENT_KEY = '__RECENT__';
export const DEFAULT_ACTIVE_DAYS = 7;

/**
 * 内置视图 key → 文案（picker / 管理弹窗 / 侧栏空态共用一处，避免三份文案分叉）。
 * 用户分区没有登记在这里，调用方按 id 回查名字。
 */
export const BUILTIN_NS: Record<string, string> = {
  [ALL_TOPICS_KEY]: '全部 topic',
  [ACTIVE_KEY]: '运行中（有任务）',
  [RECENT_KEY]: '近期活跃',
};

/** 命名空间是否可见（缺省 = 可见；隐藏只影响下拉与聚焦，不删数据/配置）。 */
export function nsVisible(prefs: Partial<Prefs>, key: string): boolean {
  const m = prefs.nsVisible;
  if (!m || !(key in m)) return true;
  return m[key] !== false;
}

/**
 * 一条任务的最近活动时间（epoch ms）：updatedAtMs 与 createdAtMs 取较大者，
 * 再退到可读时间戳（外部数据边界可能只给了字符串）。没有时间 → 0。
 */
export function taskActiveMs(t: LocalTask | null | undefined): number {
  if (!t) return 0;
  const vals: unknown[] = [t.updatedAtMs, t.createdAtMs, t.updatedAt, t.completedAt, t.consumedAt, t.createdAt];
  let max = 0;
  for (const v of vals) {
    if (typeof v === 'string') max = Math.max(max, stampMs(v));
    else max = Math.max(max, Number(v) || 0);
  }
  return max;
}

/** 近 N 天活跃的行 key 集合（'board:<id>' | 裸仓库 key）；N ≤ 0 视为默认窗口。 */
export function recentRowKeys(topics: LocalTopic[] | null | undefined, rows: SideRow[], days: number): Set<string> {
  const d = Number(days) > 0 ? Number(days) : DEFAULT_ACTIVE_DAYS;
  const cutoff = Date.now() - d * 86400000;
  const byTopicKey = new Map<string, SideRow[]>();
  for (const r of rows) {
    if (r.type !== 'repo' && r.type !== 'board') continue;
    for (const t of r.topics || []) {
      if (!t || !t.key) continue;
      const bucket = byTopicKey.get(t.key) || [];
      bucket.push(r);
      byTopicKey.set(t.key, bucket);
    }
  }
  const out = new Set<string>();
  for (const t of asList<LocalTopic>(topics)) {
    if (!t || !t.key) continue;
    const hit = (t.tasks || []).some((task) => {
      if ((task as any).deletedAt) return false;
      const ms = taskActiveMs(task);
      return ms > 0 && ms >= cutoff;
    });
    if (!hit) continue;
    for (const r of byTopicKey.get(t.key) || []) out.add(rKey(r));
  }
  // 组任务物理上在成员队列里、但走向归组：组行的活跃度看它已经汇总好的 tasks
  for (const r of rows) {
    if (r.type !== 'board') continue;
    if ((r.tasks || []).some((task) => !(task as any).deletedAt && taskActiveMs(task) >= cutoff && taskActiveMs(task) > 0)) {
      out.add(rKey(r));
    }
  }
  return out;
}

/**
 * 侧栏一行（仓库 / 看板 / 全局池）。字段按 type 选择性出现：
 * 仓库行带 topicKey/cwd/topics；看板行带 count/members；全局行带 topic。
 * 值全部来自 /api 的登记与队列数据，故按「可选 + 宽松」收。
 */
export interface SideRow {
  type: 'repo' | 'board' | 'ns';
  /** 行身份（仓库 key / 看板 id / 命名空间 key） */
  key: string;
  id?: string;
  repoId?: string;
  /** 任务队列主题 key（工作台深链 #/dir/<topicKey>） */
  topicKey?: string;
  name: string;
  icon?: string;
  /** 仓库行的登记类型（repo = 本地开发仓库 / ref = 参考仓库）——侧栏按它区分图标 */
  repoType?: string;
  cwd?: string;
  desc?: string;
  boards?: Array<{ key?: string; id?: string }>;
  summary?: string;
  /** 待领取数（按走向重数；每行都有） */
  pending: number;
  /** 正在跑的数（status=claimed，按走向重数；每行都有） */
  claimed: number;
  /** 有 agent 等待回填（每行都有） */
  waiting: boolean;
  /**
   * 等待窗口的截止时刻（epoch ms；#182 侧栏倒计时用）。
   * 一行可能挂着多个队列的等待 —— 取**最早**结束的那个，它最先需要处理。
   * 0 / 缺省 = 没有在等（或数据太旧拿不到截止时刻）。
   */
  waitingDeadlineMs?: number;
  /** 看板成员数 */
  count?: number;
  /** #180：概览视图里成员行所属的命名空间 id（多归属时同一条目会多份） */
  nsId?: string;
  /** #167：ns 头行的折叠态 / 置顶标记（type='ns' 专用） */
  collapsed?: boolean;
  pinned?: boolean;
  members?: string[];
  /** 归属看板 id（仓库行平铺时为空串） */
  groupId?: string;
  topics?: LocalTopic[];
  topic?: LocalTopic;
  tasks?: LocalTask[];
}

/** buildTree 的返回面。 */
export interface SideTree {
  rows: SideRow[];
  matchCount: number;
}

/**
 * 入参归一：不是数组就当空清单（#194）。
 *
 * 侧栏是壳的唯一入口，宁肯「少一类行」也不能整块消失——非数组的 `boards`
 * 曾让整个面板抛错、树变空白；归一之后最坏情况只是少几行。
 */
function asList<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

// 兄弟模块类型桥：board-view 尚未类型化（`tasks = []` 默认值把形参推成 never[]），
// 这里按实际契约声明一次——它毕业成强类型后此桥退化为恒等。
const projectPendingBridge = projectPending as unknown as (tasks: LocalTask[] | undefined) => number;
const projectClaimedBridge = projectClaimed as unknown as (tasks: LocalTask[] | undefined) => number;
const isClaimedBridge = isClaimedRow as unknown as (t: LocalTask) => boolean;

// ─── 等待窗口（#182：侧栏等待标记要显示时间）─────────────────────────
//
// 服务端 topic 上有两个真相：`waiting`（僵尸标志已抹平，见 task-view.ts 的 isLiveWaiting）
// 与 `waitingUntilMs`（毫秒精度截止时刻）。这里只做「取数 / 取最早 / 格式化」，
// **不自己判定等待是否还活着**——那是后端的事，前端再判一遍必然与它分叉。
const STAMP_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;

/** `"YYYY-MM-DD HH:mm:ss"`（本地时区）→ epoch ms；解析不了返回 0。 */
function stampMs(v: unknown): number {
  const m = STAMP_RE.exec(String(v ?? '').trim());
  if (!m) return 0;
  return new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!).getTime();
}

/** 一个主题的等待截止时刻（epoch ms）；没在等 / 拿不到 → 0。 */
function topicDeadlineMs(t: LocalTopic | null | undefined): number {
  if (!t || !t.waiting) return 0;
  const ms = Number(t.waitingUntilMs) || 0;
  if (ms > 0) return ms;
  return stampMs(t.waitingUntil);
}

/** 一组截止时刻里**最早**的那个（0 = 一个都没有）。 */
function earliestDeadline(list: unknown[]): number {
  let min = 0;
  for (const v of list) {
    const d = Number(v) || 0;
    if (d > 0 && (!min || d < min)) min = d;
  }
  return min;
}

/**
 * 等待倒计时的人读文本（侧栏等待标记）：`剩 4:32` / `剩 1:02:03`；
 * 已过截止 → `已超时`（服务端通常已把 waiting 抹平，这里只是兜底一帧）。
 *
 * @param deadlineMs 截止时刻（epoch ms）
 * @param nowMs      当前时刻（组件每秒推进）
 */
export function fmtWaitLeft(deadlineMs: unknown, nowMs: number = Date.now()): string {
  const d = Number(deadlineMs) || 0;
  if (!d) return '';
  const left = d - nowMs;
  if (left <= 0) return '已超时';
  const s = Math.ceil(left / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `剩 ${h}:${String(m).padStart(2, '0')}:${ss}` : `剩 ${m}:${ss}`;
}

/** 截止时刻的钟点（tooltip 用）：`10:31:02`；拿不到 → ''。 */
export function fmtDeadlineClock(deadlineMs: unknown): string {
  const d = Number(deadlineMs) || 0;
  if (!d) return '';
  const t = new Date(d);
  return [t.getHours(), t.getMinutes(), t.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

/**
 * 构建侧边栏行模型。
 * @param repos   开发仓库（type != ref），每条带 id / name / key / path / boards[]
 * @param boards  看板，每条带 id / name / desc / repos[]
 * @param topics  本机任务队列（按 cwd 匹配仓库），每条可带 repo
 * @param prefs   UI 偏好（order / hidden / folded）
 * @param kw      搜索关键词（'' = 不过滤）
 * @returns {{rows: Array, matchCount: number}}
 */
export function buildTree(
  repos: RepoRow[] | null | undefined,
  boards: BoardRow[] | null | undefined,
  topics: LocalTopic[] | null | undefined,
  prefs: Partial<Prefs>,
  kw = ''
): SideTree {
  const q = String(kw || '').trim().toLowerCase();
  // 三份入参都在这里归一（#194）：外部载荷形状不该让侧栏整块消失
  const repoList = asList<RepoRow>(repos);
  const boardList = asList<BoardRow>(boards);
  const topicList = asList<LocalTopic>(topics);

  // 仓库 → 任务队列：按路径归位。topic.repo 由服务端按 cwd 匹配登记得到；
  // 没匹配上的（目录没登记）不单独成行——它不属于任何仓库，也不该有自己的入口。
  const topicsOf = new Map<string, LocalTopic[]>();
  for (const t of topicList) {
    const rid = t.repo && t.repo.id;
    if (!rid) continue;
    const bucket = topicsOf.get(rid);
    if (bucket) bucket.push(t);
    else topicsOf.set(rid, [t]);
  }

  // 仓库行：任务数 = 该仓库下所有 topic 的待领取之和
  //
  // **两种 key 别混**：
  //   key      = 仓库身份（归一化远程地址派生）——排序、隐藏、看板归属都用它；
  //   topicKey = 任务队列主题的 key（sha1(目录名)）——工作台深链 #/dir/<topicKey> 用它。
  // 两者不是一回事：仓库 key 跨机稳定，topic key 是本机队列的身份。
  const repoRows: SideRow[] = repoList
    .map((r) => {
      const ts = topicsOf.get(r.id) || [];
      // 仓库行默认指向第一个队列主题（ts 非空时必存在）
      const first = ts[0];
      return {
        type: 'repo',
        key: r.key || r.id,
        repoId: r.id,
        topicKey: first ? first.key : '',
        name: r.name,
        icon: r.icon || '',        // 项目图标（emoji/单字符；空 = 默认文件夹图标）
        repoType: r.type || 'repo', // 侧栏图标按「开发仓库 / 参考仓库」分开画
        cwd: r.path || '',
        desc: r.desc || '',
        boards: r.boards || [],
        summary: ts.map((t) => t.summary).filter(Boolean).join(' / '),
        // 仓库行徽标 = **项目走向**的待领取之和（#85：组任务走组页，不在项目侧
        // 计数。服务端 topic.pending 是队列真相、含组任务——面板侧按走向重数）
        pending: ts.reduce((n, t) => n + projectPendingBridge(t.tasks), 0),
        // 同口径数「正在跑」——服务端的 topic.claimed 含组任务，直接用会和 #85 的项目侧徽标分叉
        claimed: ts.reduce((n, t) => n + projectClaimedBridge(t.tasks), 0),
        waiting: ts.some((t) => t.waiting),
        // 等待标记的倒计时用它（多队列取最早结束的那个窗口）
        waitingDeadlineMs: earliestDeadline(ts.map(topicDeadlineMs)),
        topics: ts,
      };
    });
  const byKey = new Map<string, SideRow>(repoRows.map((r): [string, SideRow] => [r.key, r]));

  // 命中：仓库名 / key / 路径 / 描述 / 任务现状
  // 入参放宽到「带这些字段的行」：仓库行与看板行（BoardRow）都走同一套命中判定
  const hit = (r: { name?: string; key?: string; cwd?: string; desc?: string; summary?: string }) =>
    !q ||
    String(r.name || '').toLowerCase().includes(q) ||
    String(r.key || '').toLowerCase().includes(q) ||
    String(r.cwd || '').toLowerCase().includes(q) ||
    String(r.desc || '').toLowerCase().includes(q) ||
    String(r.summary || '').toLowerCase().includes(q);

  const matched = repoRows.filter(hit);

  const rows: SideRow[] = [];

  // 看板行（分组）：**不铺成员仓库子行**——侧栏操作的对象是「工作组」，
  // 成员清单与项目切换收进组详情面板（#/group/<id>，面板内下拉选项目）。
  // 但组行**可以展开本组任务**（与仓库行的任务子行同构，#251 补）：任务由成员队列里
  // frontmatter.board 指向本组的行汇总而来，与组页「本组任务」同口径。
  // 组行徽标 = 这些任务的待领取数（#85 两种走向：成员项目的纯项目任务不算组内待领取，
  // 同一仓库属于两组时也不重复计数）。
  for (const b of boardList) {
    // 外部数据边界：/api/boards 的成员表（{key,id}），形状由后端 schema 决定
    const memberRepos = (b.repos || []) as Array<{ key?: string; id?: string }>;
    // 看板成员按 key 存；本地未拥有的占位成员没有登记，不成行（只占组里的位置）
    const members = memberRepos
      .map((m) => (m.key ? byKey.get(m.key) : undefined))
      .filter((m): m is SideRow => !!m);
    // 搜索时：命中成员也算命中这个组（组行代表它的全部成员）
    const memberHit = members.some(hit);
    if (q && !hit(b) && !memberHit) continue;
    // 本组任务 = 成员队列里**正文 frontmatter.board 指向本组**的任务（与组页
    // 「本组任务」同口径）。侧栏展开子行与行徽标读同一份，避免计数和列表对不上。
    const boardTasks = members
      .flatMap((m) => (m.topics || []).flatMap((t) => t.tasks || []))
      .filter((x) => !x.deletedAt && taskInBoard(x, b));
    rows.push({
      type: 'board',
      id: b.id,
      key: b.key || b.id,
      name: b.name,
      desc: b.desc || '',
      count: memberRepos.length,
      pending: boardTasks.filter(isPendingRow).length,
      claimed: boardTasks.filter(isClaimedBridge).length,
      waiting: members.some((m) => m.waiting),
      // 组行的等待标记看成员的窗口（取最早结束的那个）
      waitingDeadlineMs: earliestDeadline(members.map((m) => m.waitingDeadlineMs)),
      members: memberRepos.map((m) => m.key ?? ''),
      tasks: boardTasks,
    });
  }

  // **仓库是独立的模块，项目组只是指向它的指针**（任务 #61 反馈）：
  // 组行 = 指针（聚合入口），**不铺成员**；仓库行 = 模块，**每个仓库一行**，
  // 且**永远不因为被组链接就消失**——仓库行平铺，组行只挂自己的任务子行（展开态）。
  //
  // 「显示哪些」由设置面板「侧栏显示」一栏编排（隐藏清单走 prefs.hidden）。
  for (const r of matched) {
    rows.push({ ...r, groupId: '' });
  }

  // 排序：用户编过的顺序在前（order 存 key），其余按名称自然序
  //
  // **分组要读成组**：看板的成员行紧跟在该看板行下面，不跟未归组的仓库混在
  // 全局名称序里——否则「nx 一类」看着只是一堆缩进的行，组不成类。
  // 桶 = 看板（行与成员同桶，成员在看板行之后）；未归组的仓库排在所有桶之后。
  const orderIdx = new Map<string, number>(
    (prefs.order || []).map((k, i): [string, number] => [k, i])
  );
  const bucketOf = new Map<string, number>(); // boardId -> 桶序号
  boardList.forEach((b, i) => bucketOf.set(b.id, i));
  const looseBucket = boardList.length; // 未归组的仓库
  const bucketOfRow = (r: SideRow): number => {
    if (r.type === 'board') return bucketOf.get(r.id ?? '') ?? looseBucket;
    if (r.groupId) return bucketOf.get(r.groupId) ?? looseBucket;
    return looseBucket;
  };
  const sorted = rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const ia = orderIdx.has(rKey(a.r)) ? (orderIdx.get(rKey(a.r)) ?? Infinity) : Infinity;
      const ib = orderIdx.has(rKey(b.r)) ? (orderIdx.get(rKey(b.r)) ?? Infinity) : Infinity;
      if (ia !== ib) return ia - ib;
      const ka = bucketOfRow(a.r);
      const kb = bucketOfRow(b.r);
      if (ka !== kb) return ka - kb;
      // 同一桶内：看板行在前（它包着成员），再按名称
      const ga = a.r.type === 'board' ? 0 : 1;
      const gb = b.r.type === 'board' ? 0 : 1;
      if (ga !== gb) return ga - gb;
      return String(a.r.name || '').localeCompare(String(b.r.name || ''));
    })
    .map((x) => x.r);

  const out: SideRow[] = [];

  // ── #167 namespace 分区（纯 UI 组织）──
  // prefs.namespaces 非空且非搜索 → 按「置顶分区 → 普通分区（数组序）→ 未分组」渲染；
  // 分区内条目序 = ns.items 数组序。搜索时平铺（命中就要一眼看到，别折叠）。
  const nsList = Array.isArray(prefs.namespaces) ? prefs.namespaces : [];
  // #179：namespace = **命名空间切换器**，不是「一屏叠所有分区」。
  //   focus 取值：ns id（默认 = 第一个分区）/ ACTIVE_KEY（运行中）/ UNGROUPED_KEY（未分组）/
  //   ALL_KEY（全部分区概览——拖动与管理用）。**聚焦视图不输出分区头**：顶部下拉即标题。
  const focus = String(prefs.focusNs || '');
  // #180：旧数据里的 '__ALL__'（已删除的概览）按「未设置」回退到第一个 ns——不再重复显示
  const effective = (focus && focus !== ALL_KEY ? focus : '') || (nsList.length ? nsList[0]!.id : '');
  if (effective === ACTIVE_KEY && !q) {
    // dynamic「运行中」：有待领取 / 正在跑 / 等待回填的仓库/看板——替代全部目录总览的用途。
    // #269：只数待领取会让「领了正在干」的仓库整个消失（领完 pending=0），必须并上 claimed。
    out.push(
      ...sorted.filter(
        (r) =>
          (r.type === 'repo' || r.type === 'board') &&
          ((r.pending || 0) > 0 || (r.claimed || 0) > 0 || r.waiting)
      )
    );
    return { rows: out, matchCount: 0 };
  }
  // 「全部 topic」视图：所有仓库/分组各一次（不按 ns 分组、不重复）——无分区头
  if (effective === ALL_TOPICS_KEY && !q) {
    out.push(...sorted.filter((r) => r.type === 'repo' || r.type === 'board'));
    return { rows: out, matchCount: 0 };
  }
  // #275「近期活跃」：近 N 天动过任务的 topic 归属行（与「运行中」不同——按时间，不按状态）
  if (effective === RECENT_KEY && !q) {
    const activeKeys = recentRowKeys(topicList, sorted, Number(prefs.activeDays) || DEFAULT_ACTIVE_DAYS);
    const picked = sorted.filter((r) => (r.type === 'repo' || r.type === 'board') && activeKeys.has(rKey(r)));
    out.push(...sortRecentRows(picked));
    return { rows: out, matchCount: 0 };
  }
  // 概览（ALL_KEY）之外的一切 focus 都是「切到一个命名空间」：干净成员列表，无分区头
  if (effective && effective !== ALL_KEY && !q) {
    const rowByKeyFocus = new Map<string, SideRow>(sorted.map((r) => [rKey(r), r]));
    const isNsFocus = nsList.some((n) => n.id === effective);
    const nsIds = new Set(nsList.map((n) => n.id));
    const clean = (ns: (typeof nsList)[number]): string[] =>
      ns.items.filter((k) => !!k && !nsIds.has(k) && k !== UNGROUPED_KEY && k !== ACTIVE_KEY && rowByKeyFocus.has(k));
    let members: SideRow[];
    if (isNsFocus) {
      members = clean(nsList.find((n) => n.id === effective)!).map((k) => rowByKeyFocus.get(k)!).filter(Boolean);
    } else {
      members = sorted; // 未知 focus（历史脏值）→ 退化成平铺
    }
    out.push(...members);
    return { rows: out, matchCount: 0 };
  }
  if (!nsList.length || q) {
    out.push(...sorted);
    return { rows: out, matchCount: q ? out.filter((r) => r.type === 'board' || (r.type === 'repo' && !r.groupId)).length : 0 };
  }

  const rowByKey = new Map<string, SideRow>(sorted.map((r) => [rKey(r), r]));
        // #178：分区成员只认「真实条目」——分区 id / 内部标记 / 不存在的 key 直接忽略，
        // 否则会出现「分区里还有分区」。
  const nsIds = new Set(nsList.map((n) => n.id));
  const cleanItems = (ns: (typeof nsList)[number]): string[] =>
    ns.items.filter((k) => !!k && !nsIds.has(k) && k !== UNGROUPED_KEY && k !== ACTIVE_KEY && rowByKey.has(k));
  const inNs = new Set<string>(nsList.flatMap((n) => cleanItems(n)));
  // 置顶分区在前（stable sort 保持数组内相对序）
  const orderedNs = [...nsList].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  const emitted = new Set<string>();

  const nsHeader = (ns: (typeof nsList)[number]): SideRow => {
    const members = cleanItems(ns).map((k) => rowByKey.get(k)).filter((r): r is SideRow => !!r);
    return {
      type: 'ns',
      key: ns.id,
      id: ns.id,
      name: ns.name,
      count: members.length,
      pending: members.reduce((n, m) => n + (m.pending || 0), 0),
      claimed: members.reduce((n, m) => n + (m.claimed || 0), 0),
      waiting: members.some((m) => m.waiting),
      waitingDeadlineMs: earliestDeadline(members.map((m) => m.waitingDeadlineMs)),
      collapsed: !!ns.collapsed,
      pinned: !!ns.pinned,
    };
  };

  for (const ns of orderedNs) {
    out.push(nsHeader(ns));
    if (ns.collapsed) continue;
    for (const k of cleanItems(ns)) {
      const r = rowByKey.get(k);
      if (r) {
        // #180：一个 topic 可同时在多个 ns —— 概览里每份是**带 nsId 的浅拷贝**
        // （渲染 key / 行菜单「从本空间移出」都靠它；原始行对象不污染）
        out.push({ ...r, nsId: ns.id });
        emitted.add(k);
      }
    }
  }

  // #180：**没有「未分组」概念**——命名空间是标签（一个 topic 可同属多个 ns）。
  // 不在任何 ns 里的条目在概览中不出现（下拉里也没有该视图）；用户拖进目标 ns 即可。
  void inNs;
  void emitted;

  // 搜索计数按**可见行**算：组行（代表全体成员）+ 未归组仓库行——
  // 成员子行已不渲染，把它算进「N 个匹配」会数出看不见的行（全局池行也不算）。
  return { rows: out, matchCount: q ? out.filter((r) => r.type === 'board' || (r.type === 'repo' && !r.groupId)).length : 0 };
}

// 排序用的稳定标识：仓库行用全局唯一的 key，看板行用看板 id
export function rKey(row: SideRow): string {
  return row.type === 'board' ? 'board:' + String(row.id) : row.key;
}

/** 展开态 key：仓库 = topicKey（无队列退 key），分组 = board:<id>（与 toggleRow 同一口径） */
export function topicOpenKey(row: SideRow): string {
  return row.type === 'board' ? 'board:' + String(row.id || row.key) : (row.topicKey || row.key);
}

/** 全部 topic 行的展开态 key（运行中视图「收起全部」要把它们全记进 activeCollapsed） */
export function allTopicOpenKeys(rows: SideRow[]): string[] {
  return rows.filter((r) => r.type !== 'ns').map(topicOpenKey);
}

/** 任务正文抽一行标题（给侧栏子行用）；带 frontmatter 的任务先剥掉再取 */
export function taskLabel(t: LocalTask | null | undefined): string {
  // #197：正文无 frontmatter 头
  const text = String(t?.text || '');
  const m = text.match(/^#\s+(.+)$/m);
  if (m && m[1]) return m[1].trim().slice(0, 40);
  const line = text.split('\n').find((l) => l.trim());
  return (line || `#${t?.id}`).trim().slice(0, 40);
}
