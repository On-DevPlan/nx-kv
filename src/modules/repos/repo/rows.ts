// 行形状适配：SQLite 行（epoch ms + ext JSON）⇄ 视图用的 JSON 形态对象。
//
// repo 域消费的都是 JSON 形态的 store（`{repos:[...], boards:[...]}`，字符串时间戳、
// r_xxx/b_xxx id、docLinks…），repo 统一在边界上做行↔对象转换，调用方与断言一行不用改。
// 字段映射：新 schema 没有列的字段落 ext（键名见 REPO_EXT / GROUP_EXT）；
// 列 type 只二分 repo/group，dev/ref 存 ext.ext_legacy_type。
//
// **组的成员身份规则**：repo_group_members 两端都是 repos.key 外键，
// 「本地未拥有」的占位成员进不了表（FK 拒绝）→ 落 ext.ext_placeholders，
// 读时按 pos 与真实成员合并还原 JSON 数组序。
import { anyTimeMs } from '../../../core/db/time.js';
import type { Row } from '../../../core/db/driver.js';

// ─── JSON 形态 store 的类型（本仓库各域共用；历史字段可缺省） ─────────────

/** 绑定目标（ref↔repo/board 关系）。kind：'repo'/'board'（ref 侧）或 'ref'（dev 侧反向）。 */
export interface RepoLink {
  kind: 'repo' | 'board' | 'ref';
  id: string;
  note?: string;
}

/** 占位成员的线索（导入布局时记下的 name/remote/desc/type）。 */
export interface RepoHint {
  name?: string;
  remote?: string;
  desc?: string;
  type?: string;
}

/** JSON 形态登记对象（repos 表行的视图形状）。 */
export interface RepoEntry {
  id: string;
  key: string;
  keyCustom: boolean;
  name: string;
  icon: string;
  path: string;
  desc: string;
  notes: string;
  /** 'dev' | 'ref'（旧数据可能缺省 → 读取侧按 dev 兜底） */
  type: string;
  remote: string;
  remotes: string[];
  keyUpdatedAt: string;
  linked: RepoLink[];
  addedAt: string;
  updatedAt: string;
  /** 项目级「持续 get」（waitgoal）配置 */
  getLoop?: Record<string, unknown>;
  /** 文档绑定（DocRef 形状；docs 域负责校验） */
  doc?: any;
  /** 项目介绍文档集（多篇） */
  docLinks?: any[];
  /** 标签已废除：旧数据残留字段，读时丢弃 */
  tags?: unknown;
  /** 迁移前老结构：随机 id 成员（迁移时被清掉） */
  repoIds?: string[];
}

/** 组级参考绑定（group_refs 的 JSON 形态）。 */
export interface BoardRefEntry {
  id: string;
  note?: string;
}

/** JSON 形态看板对象（group 行 + 成员边的视图形状）。 */
export interface BoardEntry {
  id: string;
  /** 冻结 key（库化后落库；JSON 时代按名字现算） */
  key?: string;
  name: string;
  desc: string;
  createdAt: string;
  /** 成员按 key 存（有序） */
  repoKeys: string[];
  repoHints?: Record<string, RepoHint>;
  repoDocs?: Record<string, any>;
  doc?: any;
  docLinks?: any[];
  /** 组级参考仓库（组内共享） */
  refs?: BoardRefEntry[];
  /** 迁移前老结构：随机 id 成员（迁移时被清掉） */
  repoIds?: string[];
}

/** JSON 形态 store（loadStore/mutateStore/saveStore 的数据形状）。 */
export interface Store {
  version: number;
  repos: RepoEntry[];
  boards: BoardEntry[];
}

/** 哨兵仓库：迁移时承载「对不上真实仓库」的队列；不是用户登记的仓库。 */
export const SENTINEL_REPO_KEY = '__unbound__';

/** repos.ext 的键名（type='repo' 行）。 */
export const REPO_EXT = Object.freeze({
  LEGACY_ID: 'ext_legacy_id',
  LEGACY_TYPE: 'ext_legacy_type',
  NOTES: 'ext_notes',
  ICON: 'ext_icon',
  REMOTES: 'ext_remotes',
  KEY_CUSTOM: 'ext_key_custom',
  KEY_UPDATED_AT: 'ext_key_updated_at',
  LINKED: 'ext_linked',
  /** 导入器写的旧键名（只留 kind='ref'）；读时兜底，写一律用 LINKED。 */
  LINKED_REFS: 'ext_linked_refs',
  GETLOOP: 'ext_getloop',
  DOC: 'ext_doc',
  DOC_LINKS: 'ext_doc_links',
});

/** repos.ext 的键名（type='group' 行）。 */
export const GROUP_EXT = Object.freeze({
  LEGACY_ID: 'ext_legacy_id',
  REPO_HINTS: 'ext_repo_hints',
  PLACEHOLDERS: 'ext_placeholders',
  DOC: 'ext_doc',
  DOC_LINKS: 'ext_doc_links',
  REPO_DOCS: 'ext_repo_docs',
});

export function parseExt(raw: unknown): Record<string, any> {
  try {
    const v = JSON.parse(String(raw || '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export const jsonText = (v: unknown): string => JSON.stringify(v === undefined ? null : v);

/** epoch ms → ISO UTC 串（legacy addedAt/updatedAt 的形状）；非法 → 空串。 */
export const msToIso = (ms: unknown): string => {
  const n = Number(ms);
  return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : '';
};

/** 「ISO / 本地串 / 数字」→ epoch ms；解析不出 → fallback。 */
export const msOfAny = (v: unknown, fallback: number): number => {
  const n = anyTimeMs(v, NaN);
  return Number.isFinite(n) ? n : fallback;
};

/** 去掉 undefined 值的键（ext 里不落 null 占位，往返零漂移）。 */
export function compact(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** DB repos 行（type='repo'）→ JSON 形态登记对象。 */
export function repoRowToStore(row: Row): RepoEntry {
  const ext = parseExt(row.ext);
  const legacyRefs = Array.isArray(ext[REPO_EXT.LINKED_REFS]) ? ext[REPO_EXT.LINKED_REFS] : [];
  const out: RepoEntry = {
    // 本机行主键（r_xxx）：迁移取证 + 定位入口（updateRepo 按 id 找）
    id: String(ext[REPO_EXT.LEGACY_ID] || ''),
    key: String(row.key || ''),
    keyCustom: !!ext[REPO_EXT.KEY_CUSTOM],
    name: String(row.name || ''),
    icon: String(ext[REPO_EXT.ICON] || ''),
    path: String(row.path || ''),
    desc: String(row.description || ''),
    notes: String(ext[REPO_EXT.NOTES] || ''),
    // 列 type 只二分 repo/group；dev/ref 存 ext（登记语义，前端与导出按它分支）
    type: String(ext[REPO_EXT.LEGACY_TYPE] || 'dev'),
    remote: String(row.remote || ''),
    remotes: Array.isArray(ext[REPO_EXT.REMOTES]) ? ext[REPO_EXT.REMOTES].map(String) : [],
    keyUpdatedAt: String(ext[REPO_EXT.KEY_UPDATED_AT] || ''),
    linked: Array.isArray(ext[REPO_EXT.LINKED])
      ? ext[REPO_EXT.LINKED]
      : legacyRefs.map((id: any) => ({ kind: 'ref', id: String(id) })),
    addedAt: msToIso(row.created_at),
    updatedAt: msToIso(row.updated_at),
  };
  if (ext[REPO_EXT.GETLOOP] && typeof ext[REPO_EXT.GETLOOP] === 'object') out.getLoop = ext[REPO_EXT.GETLOOP];
  if (ext[REPO_EXT.DOC] && typeof ext[REPO_EXT.DOC] === 'object') out.doc = ext[REPO_EXT.DOC];
  if (Array.isArray(ext[REPO_EXT.DOC_LINKS]) && ext[REPO_EXT.DOC_LINKS].length) {
    out.docLinks = ext[REPO_EXT.DOC_LINKS];
  }
  return out;
}

/**
 * DB repos 行（type='group'）+ 成员行 + 组级参考绑定 → JSON 形态看板对象。
 *
 * 成员顺序 = repo_group_members.position 与 ext_placeholders.pos 合并排序
 * （真实成员的 position 是「上次落盘时它在数组里的下标」，含占位）。
 * `refs` 来自 group_refs：组内所有仓库共享，没有仓库级绑定。
 */
export function groupRowToStore(row: Row, allMembers: Row[], allGroupRefs: Row[] = []): BoardEntry {
  const ext = parseExt(row.ext);
  const real = allMembers
    .filter((m: Row) => m.group_key === row.key)
    .map((m: Row, i: number) => ({ key: String(m.repo_key || ''), pos: Number(m.position) || 0, ord: i }));
  const phRaw = Array.isArray(ext[GROUP_EXT.PLACEHOLDERS]) ? ext[GROUP_EXT.PLACEHOLDERS] : [];
  const ph = phRaw.map((p: any, i: number) => ({
    key: String((p && p.key) || ''),
    pos: Number.isFinite(Number(p && p.pos)) ? Number(p.pos) : Number.MAX_SAFE_INTEGER,
    ord: real.length + i,
  }));
  const merged = [...real, ...ph].sort((a, b) => a.pos - b.pos || a.ord - b.ord);
  const repoKeys = merged.map((m) => m.key);

  const out: BoardEntry = {
    id: String(ext[GROUP_EXT.LEGACY_ID] || ''),
    // 看板的 key：库化后冻结落库 —— 定位与导出用冻结 key，改名后依然正确。
    key: String(row.key || ''),
    name: String(row.name || ''),
    desc: String(row.description || ''),
    createdAt: msToIso(row.created_at),
    repoKeys,
    refs: allGroupRefs
      .filter((l: Row) => l.group_key === row.key)
      .map((l: Row) => ({ id: String(l.ref_key || '') })),
  };
  if (ext[GROUP_EXT.REPO_HINTS] && typeof ext[GROUP_EXT.REPO_HINTS] === 'object') {
    out.repoHints = ext[GROUP_EXT.REPO_HINTS];
  }
  if (ext[GROUP_EXT.DOC] && typeof ext[GROUP_EXT.DOC] === 'object') out.doc = ext[GROUP_EXT.DOC];
  if (Array.isArray(ext[GROUP_EXT.DOC_LINKS]) && ext[GROUP_EXT.DOC_LINKS].length) {
    out.docLinks = ext[GROUP_EXT.DOC_LINKS];
  }
  if (ext[GROUP_EXT.REPO_DOCS] && typeof ext[GROUP_EXT.REPO_DOCS] === 'object') {
    out.repoDocs = ext[GROUP_EXT.REPO_DOCS];
  }
  return out;
}
