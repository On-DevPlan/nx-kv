// 任务/文档共用的附件口径：归一化、展示标签、接口地址。
//
// 前端**不拼正文**：所有写入都走 `localtask attach` / `docs attach` 的
// `--no-embed` 路径（attachments + task_attach/ref_attach），正文由编辑器自己管。
import { api } from '../../../api/client.js';

/** 附件分区：正文内嵌（role=inline）/ 附件区（role=attach|doc）。 */
export type AttachAreaKind = 'area' | 'inline';

/** 附件宿主（任务侧走 localtask.attach，文档侧走 docs.attach）。 */
export type AttachHostKind = 'task' | 'doc';

/**
 * 一条附件：服务端两类清单（task_attach / ref_attach）与本地草稿条目共用。
 * 按索引签名放行——这是**外部数据边界**：任务侧、文档侧字段不同，本地草稿又是第三套（type/size/url）。
 */
export interface Attachment {
  [k: string]: any;
  id?: string | number;
  name?: string;
  title?: string;
  kind?: string;
  type?: string;
  role?: string;
  badge?: string;
  kindLabel?: string;
  size?: number | string;
  sizeText?: string | number;
  areaLabel?: string;
  area?: AttachAreaKind;
  /** 地址：文件/链接条目用；可能是 `{ href }` 形态（normAttachment 收口） */
  url?: any;
  href?: string;
  mime?: string;
  isImage?: boolean;
  locator?: string;
  refId?: string;
  taskId?: string | number;
  topicKey?: string;
  seq?: number;
  targetSeq?: number | null;
  targetKey?: string;
  targetRef?: string;
  note?: string;
  position?: number;
  meta?: Record<string, any>;
}

/** 归一化后的展示形状：各字段已收口成一套（服务端字段差异见 normAttachment）。 */
export interface NormalizedAttachment extends Attachment {
  role: string;
  area: AttachAreaKind;
  areaLabel: string;
  sizeText: string;
  href: string;
  targetSeq: number | null;
  targetKey: string;
  targetRef: string;
  locator: string;
}

/** 附件清单接口的出站形状（任务侧 / 文档侧同形）。 */
export interface AttachListData {
  attachments?: Attachment[];
}

/** 查询附件清单 / 增删绑定的取数描述（attach-common.endpointOf 的入参）。 */
export interface AttachHostRef {
  hostId?: string | number;
  hostKey?: string;
  hostCwd?: string;
  refId?: string;
}

/** 一类来源的可用性（「添加附件」弹窗按它决定显示哪几块）。 */
export interface AttachAllow {
  file: boolean;
  url: boolean;
  /** 本地文件夹（kind=folder）：只登记目录路径指针，不复制目录内容（#133） */
  folder: boolean;
  task: boolean;
  ref: boolean;
  /** #184 参考仓库（kind=repo）：只登记指针，交付时强制参考源码 */
  repo: boolean;
}

/** 可关联的任务（本主题内）：编号（seq）+ 标题 + 全局行 id（正文 nxkv 链接用）。 */
export interface TaskOption {
  id: string | number;
  text?: string;
  title?: string;
  status?: string;
  /** tasks.id（全局行主键）：拼 nxkv://task/<id> 与跨主题反查用 */
  taskId?: number;
  /** 任务所在主题 key（跨主题引用时带出） */
  topicKey?: string;
}

/** 可关联的文档（ref）：弹窗自己拉一份，或由宿主传入。 */
export interface DocOption {
  /** 提交给 attach 的文档地址：refId / ref:<id> */
  ref: string;
  /** 列表主标签：desc（缺省回落到文档标题） */
  title?: string;
  /** 次级说明：desc 与标题不同时给标题，便于区分同名文档 */
  sub?: string;
  /** 文档短描述（提示词与列表的快速定位标签） */
  desc?: string;
  name?: string;
}

/** 可 @ 引用的仓库（GET /api/repos 的一行）。 */
export interface RepoOption {
  /** 归一化仓库 key（正文里 nxkv://repo/<key> 与提示词标识 repo:<key>） */
  key: string;
  name?: string;
  desc?: string;
  type?: string;
  path?: string;
}

/**
 * @ 搜索范围（当前主题）：
 *   topicKey 给定时任务直接用该队列；否则由 repoKey / groupKey 从面板快照里取。
 *   文档按宿主视图查（仓库自己的文档 / 组域文档集）。
 */
export interface MentionScope {
  topicKey?: string;
  repoKey?: string;
  groupKey?: string;
  excludeTaskId?: string | number;
  excludeRefId?: string | number;
}

/** 文档归属查询参数（与 docs.bindings 的 host / group 两个视图同口径）。 */
export function docsBindingsQuery(scope?: MentionScope | null): URLSearchParams | null {
  if (!scope) return null;
  const q = new URLSearchParams();
  if (scope.groupKey) q.set('group', scope.groupKey);
  else if (scope.repoKey) q.set('host', scope.repoKey);
  else return null;
  return q;
}

/** 当前主题的文档集（标题 / desc / refId），供 @ 面板搜索。 */
export async function loadScopeDocs(scope?: MentionScope | null): Promise<DocOption[]> {
  const q = docsBindingsQuery(scope);
  if (!q) return [];
  const r = await api<{ bindings?: Array<Record<string, any>> }>('/api/docs/bindings?' + q.toString());
  const seen = new Set<string>();
  return (r.bindings || [])
    .map((b) => {
      const refId = String(b.refId || '');
      const title = String(b.title || b.desc || b.summary || refId);
      const desc = String(b.desc || '');
      return {
        ref: refId ? 'ref:' + refId : '',
        title,
        sub: desc && desc !== title ? desc : undefined,
        desc,
      };
    })
    .filter((d) => {
      if (!d.ref || seen.has(d.ref)) return false;
      seen.add(d.ref);
      return true;
    });
}

/** 全局文档库（标题 / desc / refId），供 @ 面板有关键字时按标题 + desc 搜全库。 */
export async function loadAllDocs(): Promise<DocOption[]> {
  const r = await api<{ docs?: Array<Record<string, any>> }>('/api/docs');
  const seen = new Set<string>();
  return (r.docs || [])
    .map((d) => {
      const refId =
        String(d.refId || '').replace(/^ref:/i, '') || String(d.docId || '').replace(/^ref:/i, '');
      const title = String(d.name || d.title || d.desc || refId);
      const desc = String(d.desc || '');
      return {
        ref: refId ? 'ref:' + refId : '',
        title,
        sub: desc && desc !== title ? desc : undefined,
        desc,
      };
    })
    .filter((d) => {
      if (!d.ref || seen.has(d.ref)) return false;
      seen.add(d.ref);
      return true;
    });
}

/** 全局仓库清单，供 @ 面板按所有仓库名引用（不限于已挂载的附件）。 */
export async function loadAllRepos(): Promise<RepoOption[]> {
  const r = await api<RepoOption[] | { repos?: RepoOption[] }>('/api/repos');
  const arr = Array.isArray(r) ? r : (r && Array.isArray(r.repos) ? r.repos : []);
  return arr
    .map((x) => ({
      key: String(x.key || '').trim(),
      name: String(x.name || x.key || '').trim(),
      desc: String(x.desc || ''),
      type: String(x.type || 'dev'),
      path: String(x.path || ''),
    }))
    .filter((x) => !!x.key);
}

/** 主题任务搜索的一行（localtask.search 轻量出参）。 */
export interface TaskSearchRow {
  id: number;
  rowId: number;
  status: string;
  title: string;
  round?: number;
  board?: string;
  createdAt?: string;
}

/** localtask.search 的一页结果。 */
export interface TaskSearchPage {
  key: string;
  name?: string;
  total: number;
  limit: number;
  tasks: TaskSearchRow[];
}

/** 主题任务 SQL 搜索（关键字 + 最新排序，取前 limit 条）；不拉整主题正文。 */
export function searchTopicTasks(
  key: string,
  q: string,
  limit = 6,
): Promise<TaskSearchPage> {
  const params = new URLSearchParams({ key, sort: 'latest', limit: String(limit) });
  if (String(q || '').trim()) params.set('q', String(q).trim());
  return api<TaskSearchPage>('/api/localtasks/search?' + params.toString());
}

/** 端点三件套：清单 / 挂载 / 解除。 */
export interface AttachEndpoint {
  list: () => Promise<AttachListData>;
  attach: (body: Record<string, any>) => Promise<any>;
  /** #189：移除 = 只解除关联（不传 purge——资源清理走库级 GC） */
  detach: (attachment: string | number | undefined) => Promise<any>;
}

/** 待确认条目 → attach 请求体的最小形状（attachBodyOf 的入参）。 */
export interface AttachDraftItem {
  source: string;
  fileId?: string | null;
  name?: string;
  url?: string;
  /** 本地文件夹的绝对路径（kind=folder；服务端按它登记路径指针，#133） */
  folder?: string;
  seq?: number | string;
  /** 全局 tasks.id（文档侧 attach 的 --task 口径） */
  taskId?: number | string;
  docRef?: string;
  /** #184：仓库 key（kind=repo；服务端按它查已登记元数据） */
  repoKey?: string;
  note?: string;
  inline?: boolean;
}

export const AREA_LABEL: Record<AttachAreaKind, string> = { inline: '正文内嵌', area: '附件区' };
export const AREA_OF = (role: string): AttachAreaKind => (role === 'attach' || role === 'doc' ? 'area' : 'inline');

const IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;

export function fmtSize(n: number | string | null | undefined) {
  const v = Number(n) || 0;
  if (!v) return '';
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(0)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

export function contentUrl(id: unknown) {
  return `/api/file/content/${encodeURIComponent(String(id))}`;
}

/** 文档地址 → 面板 docId（ref: / path:）。ref 条目请直接用 refId，不走这里。 */
export function docIdOfLocator(locator: unknown) {
  const s = String(locator || '').replace(/\\/g, '/');
  if (/^(ref|path):/.test(s)) return s;
  if (/^\/|[A-Za-z]:\//.test(s)) return `path:${s}`;
  return '';
}

/** 统一展示形状：服务端两类清单字段不同，这里收口成一套。 */
export function normAttachment(a: Attachment): NormalizedAttachment {
  const role = String(a.role || 'inline');
  const meta = a.meta || {};
  const isImage =
    a.kind === 'file' &&
    (a.isImage === true || /^image\//i.test(a.mime || '') || IMG_EXT.test(a.name || ''));
  const urlText: string = typeof a.url === 'string' ? a.url : a.url && a.url.href ? String(a.url.href) : '';
  return {
    ...a,
    role,
    area: AREA_OF(role),
    areaLabel: AREA_LABEL[AREA_OF(role)],
    kind: a.kind === 'file' && isImage ? 'image' : a.kind,
    sizeText: fmtSize(a.size),
    // 文件走内容接口；folder 是**路径指针**（目录在用户磁盘原地），
    // 没有可打开的 URL —— 别给它编一条会 404 的链接。
    href: a.kind === 'file' ? contentUrl(a.id) : a.kind === 'folder' ? '' : a.href || urlText,
    // 内部引用（task/ref）的定位字段在两条清单里位置不同：任务侧 resourceOf 已摊平，
    // 文档侧只有原始行（meta / targetKey）——这里统一收口。
    taskId: Number(a.taskId ?? meta.taskId) || 0,
    topicKey: String(a.topicKey || meta.topicKey || a.targetKey || ''),
    seq: Number(a.seq ?? a.targetSeq ?? meta.seq) || 0,
    refId: String(a.refId || meta.refId || (a.kind === 'ref' ? a.targetKey || '' : '')),
    repoKey: String(a.repoKey || meta.repoKey || (a.kind === 'repo' ? a.targetKey || '' : '')),
    localPath: String(a.localPath || a.absPath || meta.localPath || ''),
    missing: !!a.missing,
    title: String(a.title || a.name || ''),
    targetSeq: a.targetSeq ?? (a.meta && a.meta.seq) ?? null,
    targetKey: a.targetKey || (a.meta && a.meta.topicKey) || '',
    targetRef: a.targetKey || (a.meta && a.meta.refId) || '',
    locator: a.locator || (a.meta && a.meta.locator) || '',
  };
}

const KIND_BADGE: Record<string, string> = { image: '图片', file: '文件', url: '链接', task: '任务', ref: '文档', folder: '文件夹', repo: '仓库' };
export const badgeOf = (kind: string | undefined) => KIND_BADGE[kind || ''] || '附件';

/** 任务侧/文档侧的列表与关系接口（同一套字段，只换 URL）。 */
export function endpointOf(host: AttachHostKind | undefined, { hostId, hostKey, hostCwd, refId }: AttachHostRef): AttachEndpoint {
  if (host === 'task') {
    // 任务定位二选一：全局池用 key，代码目录用 cwd（后端 getTask 两种都认）。
    const where: { key?: string; cwd?: string } = hostKey ? { key: hostKey } : hostCwd ? { cwd: hostCwd } : {};
    const q = new URLSearchParams({ id: String(hostId) });
    if (hostKey) q.set('key', hostKey);
    else if (hostCwd) q.set('cwd', hostCwd);
    return {
      list: () => api<AttachListData>(`/api/localtasks/attachments?${q.toString()}`),
      attach: (body) => api('/api/localtasks/attach', {
        method: 'POST',
        body: { id: Number(hostId), ...where, ...body, noEmbed: true },
      }),
      detach: (attachment) => api('/api/localtasks/attach', {
        method: 'DELETE',
        body: { id: Number(hostId), ...where, attachment },
      }),
    };
  }
  const q = new URLSearchParams({ ref: String(refId || '') });
  return {
    list: () => api<AttachListData>(`/api/docs/attachments?${q.toString()}`),
    attach: (body) => api('/api/docs/attach', { method: 'POST', body: { ref: refId, ...body, noEmbed: true } }),
    detach: (attachment) => api('/api/docs/attach', {
      method: 'DELETE',
      body: { ref: refId, attachment },
    }),
  };
}

/** 待确认条目 → attach 请求体（文件先上传拿到 fileId）。
 *
 * 文档来源的**字段名按宿主分**（#165）：任务侧 action 收 `ref`（localtask.attach），
 * 文档侧收 `doc`（docs.attach）——发错键会原样透传，attachToTask 收不到 ref。
 * `note`（绑定说明 / desc）与 `inline`（文档进原文，#162）随条目透传。
 */
export function attachBodyOf(item: AttachDraftItem, host: AttachHostKind = 'task'): Record<string, any> {
  if (item.source === 'file') return { fileId: item.fileId, name: item.name };
  if (item.source === 'url') return { url: item.url, name: item.name };
  // 本地文件夹（#133）：只把**路径**交给服务端（kind=folder），目录内容不入库。
  if (item.source === 'folder') return { folder: item.folder, name: item.name };
  if (item.source === 'task') {
    // 任务侧 action 收队列内编号（seq）；文档侧 action 收全局 tasks.id——两端口径不同。
    const id = host === 'doc' ? String(item.taskId ?? item.seq ?? '') : String(item.seq);
    return { task: id, name: item.name };
  }
  // #184：参考仓库——只给 key，服务端校验「已登记」后按 repoAttachmentId 去重登记
  if (item.source === 'repo') return { repo: item.repoKey, name: item.name };
  if (item.source === 'ref') {
    const body: Record<string, any> = host === 'doc'
      ? { doc: item.docRef, name: item.name }
      : { ref: item.docRef, name: item.name };
    if (item.note) body.note = item.note;
    if (host !== 'doc' && item.inline) body.inline = true;
    return body;
  }
  return {};
}
