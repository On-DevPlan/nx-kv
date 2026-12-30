// 文档附件（ref_attach：文档的资源关系，与任务侧同一套语义）。
import { getDoc, updateDoc } from './service.js';
import type { DocGetResult } from './service.js';
import { badInput } from '../../core/errors.js';
import { getDb } from '../../core/db/index.js';
import { tx } from '../../core/db/tx.js';
import {
  ensureDocRef,
  ensureRefAttachment,
  ensureTaskAttachment,
  ensureUrlAttachment,
  linkAttachment,
  listRefAttachments,
  registerFolder,
  registerRepoAttachment,
  unlinkAttachment,
  upsertFileAttachment,
} from '../../core/attachmentdb.js';
import type { LinkedAttachmentView } from '../../core/attachmentdb/query.js';
import { localUpload } from '../../core/localatt.js';
import { contentTypeOf, isImageName } from '../../core/filekind.js';
import { appendEmbed } from '../../shared/attach.js';
import { readFile } from 'node:fs/promises';
import { basename, resolve as resolvePath } from 'node:path';

const clean = (v: unknown): string => String(v || '').trim();

/** 取文档的 refId（refs 的稳定键）：自有直接给 id；外部 path 先登记成 external ref。 */
async function docRefOf(ref: unknown): Promise<{ d: DocGetResult; refId: string }> {
  const d = await getDoc({ ref });
  if (!d || d.missing) throw badInput('文档不存在: ' + String(ref || ''));
  if (d.dir) throw badInput('目录绑定不能挂附件（请指定单个文档）');
  let refId = String(d.refId || '');
  if (!refId && d.path) refId = ensureDocRef(getDb(), { locator: d.path }) || '';
  if (!refId) throw badInput('无法定位文档: ' + String(ref || ''));
  return { d, refId };
}

/** docs attachments 的出参。 */
export interface DocAttachmentsResult {
  refId: string;
  attachments: Array<LinkedAttachmentView & { docTitle?: string; title?: string }>;
}

/** 这篇文档用了哪些资源（ref_attach：图片/文件/URL/内部 task、ref 引用）。 */
export async function listDocAttachments({ ref }: { ref?: unknown } = {}): Promise<DocAttachmentsResult> {
  const { refId } = await docRefOf(ref);
  const attachments: Array<LinkedAttachmentView & { docTitle?: string; title?: string }> = listRefAttachments(getDb(), refId);
  // #168：ref 条目补**文档标题**（正文首行的 # 标题）——面板与编辑器都显示它
  try {
    const { refTitlesOf } = await import('./brief.js');
    const titles = await refTitlesOf(
      attachments
        .filter((a) => a.kind === 'ref')
        .map((a) => ({
          id: String((a.meta && a.meta.refId) || a.targetKey || ''),
          locator: String((a.meta && a.meta.locator) || a.targetKey || ''),
        })),
    );
    for (const a of attachments) {
      if (a.kind !== 'ref') continue;
      const t = titles.get(String((a.meta && a.meta.refId) || a.targetKey || ''));
      if (!t) continue;
      a.docTitle = t;
      a.title = t;
      a.name = t;
    }
  } catch {
    /* 读不到标题 → 不补（前端回落文件名） */
  }
  return { refId, attachments };
}

/** docs attach 的入参（CLI flag 透传，含 'no-embed' 连字符形态）。 */
export interface AttachToDocCtx {
  ref?: unknown;
  name?: unknown;
  path?: unknown;
  fileId?: unknown;
  url?: unknown;
  task?: unknown;
  doc?: unknown;
  /** 本地文件夹（登记为 kind=folder，只存路径） */
  folder?: unknown;
  /** 已登记仓库（登记为 kind=repo，只存指针；交付时强制参考源码） */
  repo?: unknown;
  noEmbed?: unknown;
  [key: string]: unknown;
}

/** docs attach 的出参。 */
export interface AttachToDocResult {
  status: 'ok';
  ref: string;
  attachmentId: string;
  kind: string;
  area: 'area' | 'inline';
  role: 'attach' | 'inline';
  markdown: string;
}

/**
 * 文档挂附件（`docs attach`）：与任务侧同一条写入路径——
 *   attachments（资源）+ ref_attach（关系，role=attach）；
 *   默认把 markdown 追加进正文，`--no-embed` 只挂附件区。
 */
export async function attachToDoc(ctx: AttachToDocCtx): Promise<AttachToDocResult> {
  const { d, refId: hostRefId } = await docRefOf(ctx.ref);
  const db = getDb();
  const displayName0 = clean(ctx.name);
  let attachmentId = '';
  let kind: string = '';
  let displayName = displayName0;
  let markdown = '';

  const mod = await import('../../shared/attach.js');
  if (ctx.path) {
    const abs = resolvePath(String(ctx.path));
    let buffer: Buffer | undefined;
    try {
      buffer = await readFile(abs);
    } catch (e) {
      const er = e as { code?: unknown; message?: unknown };
      throw badInput(`读不到文件: ${abs}（${(er && er.code) || er.message}）`);
    }
    const fileName = displayName || basename(abs);
    const rec = await localUpload({ name: fileName, buffer, contentType: contentTypeOf(fileName) });
    displayName = rec.name;
    kind = isImageName(rec.name, rec.contentType) ? 'image' : 'file';
    tx(
      (conn) => upsertFileAttachment(conn, {
        id: rec.fileId,
        name: rec.name,
        localPath: rec.path,
        mime: rec.contentType,
        size: rec.size,
        storage: 'local',
        meta: { isImage: kind === 'image', source: 'docs-cli' },
      }),
      { db, mode: 'IMMEDIATE' }
    );
    attachmentId = rec.fileId;
    markdown = mod.embedMarkdown({ name: displayName, id: rec.fileId, kind: kind as 'image' | 'file' });
  } else if (ctx.fileId) {
    const fid = String(ctx.fileId).trim();
    if (!mod.looksLikeFileId(fid)) throw badInput(`附件 id 不合法: ${fid}`);
    kind = isImageName(fid, '') ? 'image' : 'file';
    displayName = displayName || fid;
    tx(
      (conn) => upsertFileAttachment(conn, { id: fid, name: displayName, meta: { isImage: kind === 'image' } }),
      { db, mode: 'IMMEDIATE' }
    );
    attachmentId = fid;
    markdown = mod.embedMarkdown({ name: displayName, id: fid, kind: kind as 'image' | 'file' });
  } else if (ctx.url) {
    const u = String(ctx.url).trim();
    if (!/^https?:\/\//i.test(u)) throw badInput(`--url 需要 http(s) 绝对地址: ${u}`);
    attachmentId = tx((conn) => ensureUrlAttachment(conn, { url: u, name: displayName }), { db, mode: 'IMMEDIATE' }) || '';
    if (!attachmentId) throw badInput(`URL 登记失败: ${u}`);
    kind = 'url';
    markdown = `[${displayName || u}](${u})`;
  } else if (ctx.task) {
    const tid = Number(String(ctx.task).replace(/^#/, ''));
    if (!Number.isFinite(tid)) throw badInput(`--task 需要任务全局 id: ${ctx.task}`);
    attachmentId = tx((conn) => ensureTaskAttachment(conn, { taskId: tid, name: displayName }), { db, mode: 'IMMEDIATE' }) || '';
    if (!attachmentId) throw badInput(`任务不存在: ${ctx.task}`);
    kind = 'task';
    markdown = `[${displayName || `任务 #${tid}`}](nxkv://task/${tid})`;
  } else if (ctx.doc) {
    const target = await docRefOf(ctx.doc);
    const refId = target.refId;
    attachmentId = tx((conn) => ensureRefAttachment(conn, { refId, name: displayName }), { db, mode: 'IMMEDIATE' }) || '';
    if (!attachmentId) throw badInput(`找不到文档: ${ctx.doc}`);
    kind = 'ref';
    const label = target.d.title || target.d.desc || refId;
    markdown = `[${displayName || label}](nxkv://ref/${refId})`;
  } else if (ctx.folder) {
    // 本地文件夹：只登记路径指针（kind=folder, storage=external），目录内容不入库
    const rec = tx(
      (conn) => registerFolder(conn, { path: ctx.folder, name: displayName }),
      { db, mode: 'IMMEDIATE' }
    );
    attachmentId = rec.id;
    displayName = displayName || rec.name;
    kind = 'folder';
    markdown = `[${displayName}](nxkv://folder/${rec.id})`;
  } else if (ctx.repo) {
    const { reposBridge } = await import('./repos-bridge.js');
    const { getRepo } = await reposBridge();
    let info: any = null;
    try {
      info = await getRepo(ctx.repo);
    } catch {
      throw badInput(`仓库未登记或不存在: ${String(ctx.repo)}——先 nx-kv repo list 确认，或 nx-kv repo add 登记`);
    }
    let docs: string[] = [];
    try {
      const { listRepoDocs } = await import('./refs.js');
      const dv: any = await listRepoDocs(String(info.path || info.key || ctx.repo));
      docs = [dv?.main?.refId, ...((dv?.extras || []).map((x: any) => x?.refId))].filter(Boolean) as string[];
    } catch {
      docs = [];
    }
    const rec = tx(
      (conn) => registerRepoAttachment(conn, {
        key: info.key || String(ctx.repo),
        name: info.name || '',
        desc: info.desc || '',
        repoType: info.type || '',
        localPath: info.path || '',
        branch: info.branch || '',
        docs,
      }),
      { db, mode: 'IMMEDIATE' }
    );
    attachmentId = rec.id;
    displayName = displayName || rec.name;
    kind = 'repo';
    markdown = `[${displayName}](nxkv://repo/${String(info.key || ctx.repo)})`;
  }

  if (!attachmentId) {
    throw badInput('需要 --path / --fileId / --url / --task / --doc / --folder / --repo 之一');
  }

  const noEmbed = !!(ctx.noEmbed ?? ctx['no-embed']);
  const role = noEmbed ? 'attach' : 'inline';
  if (noEmbed) {
    tx(
      (conn) => {
        linkAttachment(conn, { host: 'ref', hostId: hostRefId, attachmentId, role: 'attach' });
      },
      { db, mode: 'IMMEDIATE' }
    );
  } else {
    const body = d.body || '';
    const next = appendEmbed(body, markdown);
    await updateDoc({ ref: ctx.ref, body: next });
  }

  return {
    status: 'ok',
    ref: hostRefId,
    attachmentId,
    kind,
    area: noEmbed ? 'area' : 'inline',
    role,
    markdown,
  };
}

/** docs detach 的入参。 */
export interface DetachFromDocInput {
  ref?: unknown;
  attachment?: unknown;
}

/** docs detach 的出参。 */
export interface DetachFromDocResult {
  status: 'ok';
  ref: string;
  attachment: string;
  unlinked: number;
}

/** 解除文档与资源的关系（#189：**只解除关联**，资源行与字节不动，清理走库级 GC）。 */
export async function detachFromDoc({ ref, attachment }: DetachFromDocInput = {}): Promise<DetachFromDocResult> {
  const { refId } = await docRefOf(ref);
  const attId = String(attachment || '').trim();
  if (!attId) throw badInput('需要 --attachment <资源 id>（见 docs attachments 输出）');
  const db = getDb();
  let unlinked = 0;
  tx(
    (conn) => {
      unlinked = unlinkAttachment(conn, { host: 'ref', hostId: refId, attachmentId: attId });
    },
    { db, mode: 'IMMEDIATE' }
  );
  return {
    status: 'ok',
    ref: refId,
    attachment: attId,
    unlinked,
  };
}
