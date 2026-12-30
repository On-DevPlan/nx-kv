// @ 面板的候选构建（纯函数）：当前主题任务 + 文档 + 其余附件 → 分组条目。
// 任务搜索复用 board/task-search 口径；文档 / 附件按 list-filter 的关键词口径过滤。
import { filterTasks } from '../board/task-search.js';
import { filterByKeyword } from '../list-filter.js';
import { embedForAttachment, embedForDoc, embedForRepo, embedForTask, taskLabelOf } from './attach-mention.js';
import type { Attachment, DocOption, RepoOption, TaskOption } from '../../components/md/attachments/attach-common.js';

export type MentionKind = 'task' | 'repo' | 'doc' | 'attachment';

export interface MentionItem {
  kind: MentionKind;
  key: string;
  label: string;
  hint?: string;
  desc?: string;
  status?: string;
  embed: string;
  /** 该资源已经挂在本宿主上（面板给个轻标记，不影响再次引用） */
  already?: boolean;
  attachment?: Attachment;
  task?: TaskOption;
  doc?: DocOption;
  repo?: RepoOption;
}

export interface MentionPools {
  tasks: TaskOption[];
  /** 所有已登记仓库（按名字 @ 引用；不限于已挂载附件） */
  repos?: RepoOption[];
  docs: DocOption[];
  attachments: Attachment[];
}

export interface MentionLimits {
  tasks: number;
  repos: number;
  docs: number;
  attachments: number;
}

const DEFAULT_LIMITS: MentionLimits = { tasks: 6, repos: 6, docs: 6, attachments: 5 };

const STATUS_LABEL: Record<string, string> = {
  pending: '待领取', claimed: '进行中', done: '已完成', cancelled: '已取消',
};

/** 任务状态 → 面板里的短标签（空串 = 不展示）。 */
export const taskStatusLabel = (status?: string): string => STATUS_LABEL[String(status || '')] || '';

const INTERNAL = new Set(['task', 'ref', 'repo']);

const docRefIdOf = (d: DocOption): string => String(d.ref || '').replace(/^ref:/i, '');

interface ExpandedPools {
  tasks: Array<TaskOption & { already?: boolean }>;
  extraTasks: Array<TaskOption & { already?: boolean }>;
  repos: Array<RepoOption & { already?: boolean }>;
  extraRepos: Array<RepoOption & { already?: boolean }>;
  docs: Array<DocOption & { already?: boolean }>;
  extraDocs: Array<DocOption & { already?: boolean }>;
}

/** 附件里的 task/ref/repo 也进任务/文档/仓库池（跨主题的存量引用仍可被搜到）。 */
function expandPools(pools: MentionPools): ExpandedPools {
  const tasks: Array<TaskOption & { already?: boolean }> = pools.tasks.map((t) => ({ ...t, already: false }));
  const extraTasks: Array<TaskOption & { already?: boolean }> = [];
  const repos: Array<RepoOption & { already?: boolean }> = (Array.isArray(pools.repos) ? pools.repos : [])
    .map((r) => ({ ...r, already: false }));
  const extraRepos: Array<RepoOption & { already?: boolean }> = [];
  const docs: Array<DocOption & { already?: boolean }> = pools.docs.map((d) => ({ ...d, already: false }));
  const extraDocs: Array<DocOption & { already?: boolean }> = [];
  for (const a of pools.attachments) {
    if (a.kind === 'task') {
      const seq = Number(a.seq ?? a.targetSeq) || 0;
      const gid = Number(a.taskId) || 0;
      const hit = gid ? tasks.find((t) => Number(t.taskId) === gid) : tasks.find((t) => Number(t.id) === seq);
      if (hit) { hit.already = true; continue; }
      if (gid) {
        extraTasks.push({
          id: seq || gid,
          taskId: gid,
          title: a.title || a.name,
          text: a.title || a.name || '',
          status: a.status,
          topicKey: a.topicKey,
          already: true,
        });
      }
    } else if (a.kind === 'ref') {
      const refId = String(a.refId || '').replace(/^ref:/i, '');
      if (!refId) continue;
      const hit = docs.find((d) => docRefIdOf(d) === refId);
      if (hit) { hit.already = true; continue; }
      extraDocs.push({ ref: 'ref:' + refId, title: a.title || a.name || refId, already: true });
    } else if (a.kind === 'repo') {
      const key = String(a.repoKey || a.meta?.repoKey || a.targetKey || '').trim().toLowerCase();
      if (!key) continue;
      const hit = repos.find((r) => String(r.key || '').trim().toLowerCase() === key);
      if (hit) { hit.already = true; continue; }
      extraRepos.push({ key, name: a.title || a.name || key, already: true });
    }
  }
  return { tasks, extraTasks, repos, extraRepos, docs, extraDocs };
}

export interface BuildOptions {
  /** tasks 已经由服务端按关键字过滤（SQL 搜索），不要再按标题做二次过滤 */
  tasksPreFiltered?: boolean;
}

/** 文档池二选一：有关键字搜全局文档库；空查询只给当前归属范围的文档。 */
export function docPoolForQuery(
  scopeDocs: readonly DocOption[],
  libraryDocs: readonly DocOption[],
  query: string,
): DocOption[] {
  const base = String(query || '').trim() && libraryDocs.length ? libraryDocs : scopeDocs;
  return [...base];
}

/**
 * 构建面板条目：按任务 → 文档 → 附件排序，各自限条数。
 * 任务/文档池不足时由存量附件补齐（already 标记）；其余附件（图片/文件/URL/目录/仓库）单列。
 */
export function buildMentionItems(
  pools: MentionPools,
  query: string,
  limits: Partial<MentionLimits> = {},
  opts: BuildOptions = {},
): MentionItem[] {
  const q = String(query || '').trim();
  const cap = { ...DEFAULT_LIMITS, ...limits };
  const expanded = expandPools(pools);

  const baseTasks = opts.tasksPreFiltered ? expanded.tasks : filterTasks(expanded.tasks, q);
  const extraTasks = filterTasks(expanded.extraTasks, q);
  const seen = new Set(baseTasks.map((t) => String(t.taskId || t.id)));
  const allTasks = [
    ...baseTasks,
    ...extraTasks.filter((t) => !seen.has(String(t.taskId || t.id))),
  ];

  const tasks = allTasks
    .map((t) => {
      const embed = embedForTask(t);
      if (!embed) return null;
      return {
        kind: 'task' as const,
        key: `task:${t.taskId || t.id}`,
        label: taskLabelOf(t),
        hint: Number(t.taskId) ? '' : '缺少全局 id',
        status: t.status,
        embed,
        already: !!t.already,
        task: t,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .slice(0, cap.tasks);

  const repoItems = filterByKeyword([...expanded.repos, ...expanded.extraRepos], q, (r) => [r.name, r.key, r.desc])
    .map((r) => {
      const embed = embedForRepo(r);
      if (!embed) return null;
      return {
        kind: 'repo' as const,
        key: `repo:${r.key}`,
        label: r.name || r.key,
        hint: [r.type === 'ref' ? '参考仓库' : '开发仓库', r.key].filter(Boolean).join(' · '),
        embed,
        already: !!r.already,
        repo: r,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .slice(0, cap.repos);

  const docs = filterByKeyword([...expanded.docs, ...expanded.extraDocs], q, (d) => [d.title, d.desc])
    .map((d) => {
      const embed = embedForDoc(d);
      if (!embed) return null;
      return {
        kind: 'doc' as const,
        key: `ref:${docRefIdOf(d)}`,
        label: d.title || d.desc || d.ref,
        hint: [d.sub, d.desc].find((v) => v && v !== (d.title || '')) || '',
        embed,
        already: !!d.already,
        doc: d,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .slice(0, cap.docs);

  const attachments = filterByKeyword(
    pools.attachments.filter((a) => !INTERNAL.has(String(a.kind || ''))),
    q,
    (a) => [a.title, a.name, a.kindLabel, a.badge, a.locator],
  )
    .map((a) => {
      const embed = embedForAttachment(a);
      if (!embed) return null;
      return {
        kind: 'attachment' as const,
        key: `att:${a.id || a.url || a.name || ''}`,
        label: a.title || a.name || a.locator || '附件',
        hint: [a.kindLabel || a.badge, a.sizeText, a.areaLabel].filter(Boolean).join(' · '),
        embed,
        attachment: a,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .slice(0, cap.attachments);

  return [...tasks, ...repoItems, ...docs, ...attachments];
}

/** 关键词高亮切片（不区分大小写；只匹配整串，不做分词）。 */
export function highlightParts(text: string, query: string): Array<{ text: string; hit: boolean }> {
  const src = String(text || '');
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [{ text: src, hit: false }];
  const low = src.toLowerCase();
  const out: Array<{ text: string; hit: boolean }> = [];
  let at = 0;
  while (at < src.length) {
    const i = low.indexOf(q, at);
    if (i < 0) { out.push({ text: src.slice(at), hit: false }); break; }
    if (i > at) out.push({ text: src.slice(at, i), hit: false });
    out.push({ text: src.slice(i, i + q.length), hit: true });
    at = i + q.length;
  }
  return out;
}

export const MENTION_SECTION_LABEL: Record<MentionKind, string> = {
  task: '任务',
  repo: '仓库',
  doc: '文档',
  attachment: '附件',
};