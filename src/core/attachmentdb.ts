// 统一资源表 attachments 的唯一读写实现（schema v2）：只做「资源是什么 / 归谁所有」，
// 不做业务编排。resources 管 file/url/task/ref 等资源行；relations 管
// task_attach / ref_attach 的整组重写与孤儿查询；正文里的 ![名](fileId)、
// nxkv://task|ref|folder|repo/<id>、http(s) 链接都落库（用户可见 markdown 写法不变）。
// 放 core 的原因：localatt / docs / localtask 仓储都要用，放模块层会倒挂依赖。
// 实现拆在 attachmentdb/ 子目录；本文件只是对外入口，公共 API 全部 re-export。
export {
  isFileId,
  mdfileAttachmentId,
  normalizeMdfilePath,
  parseAttachmentRefs,
  refAttachmentId,
  refIdFor,
  taskAttachmentId,
  urlAttachmentId,
} from './attachmentdb/ids.js';
export {
  ensureAttachment,
  ensureRefAttachment,
  ensureTaskAttachment,
  ensureUrlAttachment,
  upsertFileAttachment,
} from './attachmentdb/resources.js';
export {
  MDFILE_MIME,
  listMdfiles,
  findMdfileByPath,
  readMdfile,
  registerMdfile,
} from './attachmentdb/mdfile.js';
export type { MdfileRecord, MdfileRow, ReadMdfileResult } from './attachmentdb/mdfile.js';
export {
  ensureFolderAttachment,
  folderAttachmentId,
  normalizeFolderPath,
  registerFolder,
} from './attachmentdb/folder.js';
export {
  ensureRepoAttachment,
  registerRepoAttachment,
  repoLocalExists,
} from './attachmentdb/repo.js';
export {
  linkAttachment,
  syncRefAttachments,
  syncTaskAttachments,
  unlinkAttachment,
  updateAttachmentNote,
} from './attachmentdb/relations.js';
export {
  docKindOf,
  getRefBody,
  listRefDocs,
  noBodyReason,
  refDocById,
  refDocByLocator,
  upsertRefBody,
} from './attachmentdb/bodies.js';
export type { RefBodyRow, RefDocRow, DocKind } from './attachmentdb/bodies.js';
export {
  clearRefBindings,
  ensureDocRef,
  forgetDocRef,
  markRefBound,
  markUnboundRefsOrphan,
  putRefBinding,
  resolveRefId,
  syncDocAttachmentIndex,
  syncTaskAttachmentIndex,
} from './attachmentdb/docs.js';
export {
  archiveAttachmentManifests,
  getAttachment,
  listOrphans,
  listRefAttachments,
  listTaskAttachments,
  listTaskAttachmentsBySeq,
  pruneOrphans,
} from './attachmentdb/query.js';
