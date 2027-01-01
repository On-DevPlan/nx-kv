// 查询与生命周期：行视图、列表查询、孤儿资源清理、删除、旧 manifest 归档。
import { existsSync, readdirSync, renameSync, unlinkSync } from 'node:fs';
import type { Dirent } from 'node:fs';
import { join, resolve } from 'node:path';
import { metaOf, parseAttachmentRefs } from './ids.js';
import { normalizeRepoKey, repoAttachmentSeed } from './repo.js';

const ATT_SELECT = `SELECT id, kind, name, local_path, url, mime, size, hash, storage, group_id,
       target_kind, target_key, target_seq, meta,
       abs_path, anchor_dir, missing_at, last_seen_at,
       deleted_at, created_at, updated_at
  FROM attachments`;

export interface AttachmentView {
  id: string;
  kind: string;
  name: string;
  localPath: string;
  url: string;
  mime: string;
  size: number;
  hash: string;
  storage: string;
  groupId: number;
  targetKind: string;
  targetKey: string;
  /** 行值可能为 NULL（SQLite），消费方各自 Number() 归一，故这里不做窄化。 */
  targetSeq: any;
  meta: Record<string, unknown>;
  /** 外部路径类资源（folder / 历史 mdfile）的规范化绝对路径与相对链接锚点 */
  absPath: string;
  anchorDir: string;
  missingAt: number | null;
  lastSeenAt: number | null;
  deletedAt: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface LinkedAttachmentView extends AttachmentView {
  role: string;
  position: number;
  note: string | null;
}

function rowView(row: any): AttachmentView {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    localPath: row.local_path,
    url: row.url,
    mime: row.mime,
    size: Number(row.size) || 0,
    hash: row.hash,
    storage: row.storage,
    groupId: Number(row.group_id) || 0,
    targetKind: row.target_kind,
    targetKey: row.target_key,
    targetSeq: row.target_seq === null || row.target_seq === undefined ? null : Number(row.target_seq),
    meta: metaOf(row),
    absPath: String(row.abs_path || ''),
    anchorDir: String(row.anchor_dir || ''),
    missingAt: row.missing_at === null || row.missing_at === undefined ? null : Number(row.missing_at),
    lastSeenAt: row.last_seen_at === null || row.last_seen_at === undefined ? null : Number(row.last_seen_at),
    deletedAt: row.deleted_at,
    createdAt: Number(row.created_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
  };
}

export function getAttachment(conn: any, id?: string | number): AttachmentView | null {
  const row = conn.get(`${ATT_SELECT} WHERE id = :id`, { id: String(id || '') });
  return row ? rowView(row) : null;
}

/**
 * 正文里 nxkv://repo/<key> 的只读补全（#309）：关系表缺边的存量任务也要能在
 * 附件区 / 交付里看到仓库。只读——不写 attachments / task_attach；下次保存正文
 * 时 syncTaskAttachments 会把真边补上。
 */
function derivedRepoRows(conn: any, body: unknown, rows: LinkedAttachmentView[]): LinkedAttachmentView[] {
  const text = String(body || '');
  if (!text.includes('nxkv://repo/')) return [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.kind !== 'repo') continue;
    const key = normalizeRepoKey(row.meta.repoKey || row.targetKey || '');
    if (key) seen.add(key);
  }
  const out: LinkedAttachmentView[] = [];
  for (const ref of parseAttachmentRefs(text)) {
    if (ref.kind !== 'repo') continue;
    const seed = repoAttachmentSeed(conn, ref.targetRepoId);
    if (!seed || seen.has(seed.repoKey)) continue;
    seen.add(seed.repoKey);
    out.push({
      id: seed.id, kind: 'repo', name: seed.name, localPath: seed.localPath, url: '', mime: '',
      size: 0, hash: '', storage: 'external', groupId: 0, targetKind: 'repo',
      targetKey: seed.repoKey, targetSeq: null, meta: seed.meta,
      absPath: seed.localPath, anchorDir: seed.localPath, missingAt: null, lastSeenAt: null,
      deletedAt: null, createdAt: 0, updatedAt: 0,
      role: 'inline', position: Number(ref.position) || 0, note: null,
    });
  }
  return out;
}

function withDerivedRepoRows(conn: any, body: unknown, rows: LinkedAttachmentView[]): LinkedAttachmentView[] {
  const extra = derivedRepoRows(conn, body, rows);
  if (!extra.length) return rows;
  return [...rows, ...extra].sort(
    (a, b) => a.position - b.position || String(a.id).localeCompare(String(b.id))
  );
}

export function listTaskAttachments(conn: any, taskId?: string | number): LinkedAttachmentView[] {
  const rows: LinkedAttachmentView[] = conn
    .all(
      `SELECT a.id, a.kind, a.name, a.local_path, a.url, a.mime, a.size, a.hash, a.storage,
              a.group_id, a.target_kind, a.target_key, a.target_seq, a.meta,
              a.abs_path, a.anchor_dir, a.missing_at, a.last_seen_at,
              a.deleted_at, a.created_at, a.updated_at, ta.role, ta.position, ta.note
         FROM task_attach ta JOIN attachments a ON a.id = ta.attachment_id
        WHERE ta.task_id = :id AND a.deleted_at IS NULL AND a.kind <> 'mdfile'
        ORDER BY ta.position, a.id`,
      { id: Number(taskId) }
    )
    .map((r: any) => ({ ...rowView(r), role: r.role, position: Number(r.position) || 0, note: r.note }));
  const t = conn.get('SELECT body FROM tasks WHERE id = :id', { id: Number(taskId) });
  return withDerivedRepoRows(conn, t ? t.body : '', rows);
}

/** tasks 表指向队列的列名（#197 起是 repo_topic_id，迁移期的旧结构是 topic_id）——按实际列探测。 */
export function taskTopicColumn(conn: any): string {
  const cols = conn.all('PRAGMA table_info(tasks)').map((c: any) => String(c.name));
  return cols.includes('repo_topic_id') ? 'repo_topic_id' : 'topic_id';
}

/** CLI 只有 topicKey + seq 时的查询入口。 */
export function listTaskAttachmentsBySeq(conn: any, { topicKey, seq }: {
  topicKey?: string; seq?: number | string;
}): LinkedAttachmentView[] {
  const row = conn.get(
    `SELECT t.id FROM tasks t JOIN topics k ON k.id = t.${taskTopicColumn(conn)}
      WHERE k.key = :key AND t.seq = :seq`,
    { key: String(topicKey || ''), seq: Number(seq) }
  );
  return row ? listTaskAttachments(conn, Number(row.id)) : [];
}

export function listRefAttachments(conn: any, refId?: string | number): LinkedAttachmentView[] {
  const rows: LinkedAttachmentView[] = conn
    .all(
      `SELECT a.id, a.kind, a.name, a.local_path, a.url, a.mime, a.size, a.hash, a.storage,
              a.group_id, a.target_kind, a.target_key, a.target_seq, a.meta,
              a.abs_path, a.anchor_dir, a.missing_at, a.last_seen_at,
              a.deleted_at, a.created_at, a.updated_at, ra.role, ra.position
         FROM ref_attach ra JOIN attachments a ON a.id = ra.attachment_id
        WHERE ra.ref_id = :id AND a.deleted_at IS NULL AND a.kind <> 'mdfile'
        ORDER BY ra.position, a.id`,
      { id: String(refId || '') }
    )
    .map((r: any) => ({ ...rowView(r), role: r.role, position: Number(r.position) || 0, note: '' }));
  const b = conn.get('SELECT body FROM ref_bodies WHERE ref_id = :id', { id: String(refId || '') });
  return withDerivedRepoRows(conn, b ? b.body : '', rows);
}

/**
 * 无主资源：没有任何 task_attach / ref_attach 边。
 * 软删的任务/文档仍算「有主」（软删可恢复，不能在这里把字节删掉）。
 */
export function listOrphans(conn: any): AttachmentView[] {
  return conn
    .all(
      `${ATT_SELECT}
       WHERE deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM task_attach ta WHERE ta.attachment_id = attachments.id)
         AND NOT EXISTS (SELECT 1 FROM ref_attach ra WHERE ra.attachment_id = attachments.id)
       ORDER BY created_at, id`
    )
    .map(rowView);
}

function within(root: string | null | undefined, p: string | null | undefined): boolean {
  if (!root || !p) return false;
  const a = resolve(root).replace(/\\/g, '/').toLowerCase();
  const b = resolve(p).replace(/\\/g, '/').toLowerCase();
  return b === a || b.startsWith(a.replace(/\/+$/, '') + '/');
}

export function pruneOrphans(conn: any, { attachmentsRoot, dryRun = false }: {
  attachmentsRoot?: string; dryRun?: boolean;
} = {}): { removed: AttachmentView[]; skipped: AttachmentView[] } {
  const rows = listOrphans(conn);
  const removed: AttachmentView[] = [];
  const skipped: AttachmentView[] = [];
  for (const row of rows) {
    if (dryRun) {
      removed.push(row);
      continue;
    }
    const still = conn.get(
      `SELECT 1 AS x FROM task_attach WHERE attachment_id = :id
       UNION ALL SELECT 1 FROM ref_attach WHERE attachment_id = :id LIMIT 1`,
      { id: row.id }
    );
    if (still) {
      skipped.push(row);
      continue;
    }
    if (row.kind === 'file' && row.localPath && within(attachmentsRoot, row.localPath)) {
      try {
        if (existsSync(row.localPath)) unlinkSync(row.localPath);
      } catch {
        /* 文件被占用：留到下次，先不删行（否则会变成无记录的残文件） */
        skipped.push(row);
        continue;
      }
    }
    conn.run('DELETE FROM attachments WHERE id = :id AND deleted_at IS NULL', { id: row.id });
    removed.push(row);
  }
  return { removed, skipped };
}

/** 迁移后归档旧 manifest（运行时不再写它，归档只是留证据）。 */
export function archiveAttachmentManifests(root: string, tag: string): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = [];
  if (!root || !existsSync(root)) return out;
  const candidates: string[] = [];
  const local = join(root, 'local', 'manifest.json');
  if (existsSync(local)) candidates.push(local);
  let entries: Dirent[] = [];
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    entries = [];
  }
  for (const e of entries) {
    if (!e.isDirectory() || e.name === 'local') continue;
    const p = join(root, e.name, 'manifest.json');
    if (existsSync(p)) candidates.push(p);
  }
  for (const from of candidates) {
    const to = from.replace(/manifest\.json$/i, `manifest.migrated-${tag}.json`);
    try {
      if (existsSync(to)) continue;
      renameSync(from, to);
      out.push({ from, to });
    } catch {
      /* 归档失败不影响运行时（DB 已是唯一真相） */
    }
  }
  return out;
}
