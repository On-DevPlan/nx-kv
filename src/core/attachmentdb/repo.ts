// 仓库附件的登记（#184）：附件是**指针**，字节留在原 checkout 里（不 clone / 不复制）。
//
// 与 folder 的区别是语义：repo 必须已在本机登记（repo get 能取到 key / type / 文档），
// 因此正文引用 nxkv://repo/<归一化 key> 与 CLI / 面板挂载都按 key 定位到 repos 表，
// 再按 repoAttachmentId 去重登记；交付时模板直接读 meta，不必每次回查仓库表
// （但 localPath 的 exists 仍按盘上现况判定）。
import { existsSync } from 'node:fs';
import { badInput, conflict } from '../errors.js';
import { repoAttachmentId } from './ids.js';

export interface RegisterRepoAttachInput {
  /** 仓库 key（github.com/org/name 或本机登记用的 key） */
  key?: unknown;
  name?: unknown;
  desc?: unknown;
  /** ref / dev */
  repoType?: unknown;
  /** checkout 的本地绝对路径 */
  localPath?: unknown;
  branch?: unknown;
  /** 仓库已绑定的文档 refId 列表 */
  docs?: unknown;
  atMs?: number;
}

/** core 不能 import shared/repo-key（分层单向），这里保持同一归一规则的最小副本。 */
export function normalizeRepoKey(k: unknown): string {
  return String(k || '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[<>:"\\|?*\x00-\x1f]/g, '-')
    .replace(/\.git$/i, '')
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .slice(0, 160)
    .toLowerCase();
}

function parseExt(raw: unknown): Record<string, any> {
  try {
    const v = JSON.parse(String(raw || '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/**
 * 登记（或复用）一条仓库附件。按 key 幂等：同一仓库重挂复用同一行，只刷新元数据。
 */
export function registerRepoAttachment(conn: any, {
  key, name = '', desc = '', repoType = '', localPath = '', branch = '', docs = [], atMs = Date.now(),
}: RegisterRepoAttachInput = {}): { id: string; name: string; localPath: string } {
  const repoKey = normalizeRepoKey(key);
  if (!repoKey) throw badInput('repo 附件需要仓库 key（先用 nx-kv repo add 登记）');
  const absPath = String(localPath || '');
  const displayName = String(name || '').trim() || repoKey;
  const id = repoAttachmentId(repoKey);
  const cur = conn.get('SELECT id, kind FROM attachments WHERE id = :id', { id });
  if (cur && cur.kind !== 'repo') {
    throw conflict(`附件 id 冲突：${id} 已被 kind=${cur.kind} 占用，无法登记为 repo`);
  }
  const meta = JSON.stringify({
    repoKey,
    name: displayName,
    desc: String(desc || ''),
    repoType: String(repoType || ''),
    localPath: absPath,
    branch: String(branch || ''),
    docs: Array.isArray(docs) ? docs.map((x) => String(x || '')).filter(Boolean) : [],
  });
  const upsert = (targetId: string): void => conn.run(
    `INSERT INTO attachments
       (id, kind, name, local_path, url, mime, size, hash, storage, group_id,
        target_kind, target_key, target_seq, dedupe_key, meta,
        abs_path, anchor_dir, missing_at, last_seen_at, deleted_at, created_at, updated_at)
     VALUES (:id, 'repo', :name, :absPath, '', '', 0, '', 'external', 0,
             'repo', :key, NULL, :dedupe, :meta,
             :absPath, :absPath, NULL, :at, NULL, :at, :at)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       local_path = excluded.local_path,
       abs_path = excluded.abs_path,
       anchor_dir = excluded.anchor_dir,
       target_key = excluded.target_key,
       dedupe_key = excluded.dedupe_key,
       meta = excluded.meta,
       missing_at = NULL,
       last_seen_at = excluded.last_seen_at,
       deleted_at = NULL,
       updated_at = excluded.updated_at`,
    { id: targetId, name: displayName, key: repoKey, dedupe: `repo:${repoKey}`, meta, absPath, at: atMs },
  );
  upsert(id);
  return { id, name: displayName, localPath: absPath };
}

/** 仓库已绑定的文档 refId（读 ref_bindings；core 不引 docs 模块）。 */
function repoDocIds(conn: any, repoKey: string): string[] {
  try {
    return (conn.all(
      "SELECT ref_id AS refId FROM ref_bindings WHERE repo_key = :key AND type = 'repo' ORDER BY position",
      { key: repoKey }
    ) as Array<{ refId?: string }>).map((r) => String(r.refId || '')).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * 正文里出现 nxkv://repo/<归一化 key>（或旧的 att_repo_<hash> id）时：
 * 仓库已登记 → 幂等登记/复用 repo 附件；否则返回 null（不编造空指针）。
 */
export function ensureRepoAttachment(conn: any, { id, name = '', atMs = Date.now() }: {
  id?: string | null; name?: string; atMs?: number;
} = {}): string | null {
  const raw = String(id || '').trim();
  if (!raw) return null;
  // 旧正文里写的是附件 id：行还在就沿用（兼容 #184 存量数据）
  const byId = conn.get(
    "SELECT id, name FROM attachments WHERE id = :id AND kind = 'repo' AND deleted_at IS NULL",
    { id: raw }
  );
  if (byId) {
    if (name && !byId.name) {
      conn.run('UPDATE attachments SET name = :name, updated_at = :at WHERE id = :id', {
        id: byId.id, name: String(name), at: atMs,
      });
    }
    return String(byId.id);
  }
  const repoKey = normalizeRepoKey(raw);
  if (!repoKey) return null;
  const byKey = conn.get(
    "SELECT id FROM attachments WHERE kind = 'repo' AND deleted_at IS NULL AND (dedupe_key = :dedupe OR target_key = :key) ORDER BY updated_at DESC LIMIT 1",
    { dedupe: `repo:${repoKey}`, key: repoKey }
  );
  if (byKey) return String(byKey.id);
  const row = conn.get(
    "SELECT key, name, description, path, ext FROM repos WHERE key = :key AND type <> 'group' AND deleted_at IS NULL",
    { key: repoKey }
  );
  if (!row) return null;
  const ext = parseExt(row.ext);
  const rec = registerRepoAttachment(conn, {
    key: repoKey,
    name: row.name || repoKey,
    desc: row.description || '',
    repoType: ext.ext_legacy_type || 'dev',
    localPath: row.path || '',
    docs: repoDocIds(conn, repoKey),
    atMs,
  });
  return rec.id;
}

/** 正文 repo 引用的只读视图源（不落库）：与 registerRepoAttachment 写出的 meta 同形。 */
export interface RepoAttachmentSeed {
  id: string;
  name: string;
  repoKey: string;
  localPath: string;
  meta: Record<string, any>;
}

/**
 * 只读取一个仓库引用的附件视图源：已有资源行就沿用它的 id/元数据，
 * 否则按 repos 登记现算；未登记的仓库返回 null（不编造指针）。
 */
export function repoAttachmentSeed(conn: any, key: unknown): RepoAttachmentSeed | null {
  const repoKey = normalizeRepoKey(key);
  if (!repoKey) return null;
  const row = conn.get(
    "SELECT id, name, target_key, abs_path, meta FROM attachments WHERE kind = 'repo' AND deleted_at IS NULL AND (dedupe_key = :dedupe OR target_key = :key) ORDER BY updated_at DESC LIMIT 1",
    { dedupe: `repo:${repoKey}`, key: repoKey }
  );
  if (row) {
    const m = parseExt(row.meta);
    const rk = normalizeRepoKey(m.repoKey || row.target_key || repoKey) || repoKey;
    const localPath = String(m.localPath || row.abs_path || '');
    const name = String(m.name || row.name || rk);
    return { id: String(row.id), name, repoKey: rk, localPath, meta: { ...m, repoKey: rk, name, localPath } };
  }
  const repo = conn.get(
    "SELECT key, name, description, path, ext FROM repos WHERE key = :key AND type <> 'group' AND deleted_at IS NULL",
    { key: repoKey }
  );
  if (!repo) return null;
  const ext = parseExt(repo.ext);
  const name = String(repo.name || '').trim() || repoKey;
  const localPath = String(repo.path || '');
  return {
    id: repoAttachmentId(repoKey),
    name,
    repoKey,
    localPath,
    meta: {
      repoKey,
      name,
      desc: String(repo.description || ''),
      repoType: ext.ext_legacy_type || 'dev',
      localPath,
      branch: '',
      docs: repoDocIds(conn, repoKey),
    },
  };
}

/** 盘上是否还有这个 checkout（交付时现判，不用登记时的快照）。 */
export function repoLocalExists(localPath: unknown): boolean {
  const p = String(localPath || '');
  return !!p && existsSync(p);
}
