// dir 页的 API 收口：页面组件（index / task-actions / task-feedback / task）只消费
// 这里的函数，不直接调 api()（模板约定）。
// #251 起任务 CRUD / 批量那一组下沉到 api/tasks.ts，这里 re-export 保持既有 import 面不变。
import { api } from '../../api/client.js';
import type { TaskMutationResult } from '../../api/tasks.js';
import type { ChainApi, GoalLogData } from './task-utils.js';

export * from '../../api/tasks.js';

/** 任务链（GET /api/localtasks/chain?<q>）。 */
export function getTaskChain(query: string): Promise<ChainApi> {
  return api(`/api/localtasks/chain?${query}`);
}

/** 时间目标日志（GET /api/localtasks/timegoal-log?<q>）。 */
export function getGoalLog(query: string): Promise<GoalLogData> {
  return api(`/api/localtasks/timegoal-log?${query}`);
}

/** 克隆任务（POST /api/localtasks/clone）。 */
export function cloneTask(body: { id: number; cwd?: string }): Promise<TaskMutationResult> {
  return api('/api/localtasks/clone', { method: 'POST', body });
}

/** 派生任务（POST /api/localtasks/fork）。 */
export function forkTask(body: { id: number; cwd?: string }): Promise<TaskMutationResult> {
  return api('/api/localtasks/fork', { method: 'POST', body });
}

/** 任务附件清单（GET /api/localtasks/attachments?<q>；返回原样透出，调用方自行取字段）。 */
export function getTaskAttachments(query: string): Promise<any> {
  return api(`/api/localtasks/attachments?${query}`);
}


/** 任务正文的块索引（GET /api/localtasks/blocks?<q>）：评论「定位」与锚采集用（taskId = tasks.id，锚的权威身份）。 */
export function getTaskBlocks(query: string): Promise<{ id: number; taskId?: number; blocks: Array<{ seq: number; blockId: string; hash: string; excerpt: string }> }> {
  return api(`/api/localtasks/blocks?${query}`);
}

/** 领取预览（POST /api/localtasks/preview；不落任何状态）。 */
export function previewTask(body: Record<string, unknown>): Promise<any> {
  return api('/api/localtasks/preview', { method: 'POST', body });
}

/** 草稿提交后通知插件迁移草稿键数据（POST /api/plugins/task-created；失败不影响任务）。 */
export function notifyPluginTaskCreated(body: {
  draftKey: string;
  taskId: number;
  taskText?: string;
  topic?: string;
  group?: string;
  repo?: string;
  cwd?: string;
  boardKey?: string;
  projectKey?: string;
  status?: string;
}): Promise<{ notified?: string[]; warnings?: string[] }> {
  return api('/api/plugins/task-created', { method: 'POST', body });
}

/** gettask 插件区块声明（GET /api/plugins/gettask；任务编辑页 dock tab）。 */
export function getTaskPlugins(query: { topic?: string; taskId?: string }): Promise<{
  entries?: any[];
  warnings?: string[];
}> {
  const q = new URLSearchParams();
  if (query.topic) q.set('topic', query.topic);
  if (query.taskId) q.set('taskId', query.taskId);
  const s = q.toString();
  return api(`/api/plugins/gettask${s ? `?${s}` : ''}`);
}

// ── 回收站（#208）：软删任务的列表 / 恢复 / 彻底清除 ──────────────────────────

/** 软删任务行（回收站列表）。 */
export interface TrashTask {
  id: number;
  status: string;
  title: string;
  createdAt: string;
  deletedAt: string;
}

/** 本主题的软删任务清单（GET /api/localtasks/tasks?deleted=true）。 */
export function fetchTrashTasks(qs: string): Promise<{ tasks: TrashTask[] }> {
  return api('/api/localtasks/tasks?' + qs);
}

/** 恢复一条软删任务（POST /api/localtasks/tasks/restore）。 */
export function restoreTrashTask(body: Record<string, unknown>): Promise<unknown> {
  return api('/api/localtasks/tasks/restore', { method: 'POST', body });
}

/** 彻底清除（DELETE /api/localtasks/item；purge=true，不可逆）。 */
export function purgeTrashTask(body: Record<string, unknown>): Promise<unknown> {
  return api('/api/localtasks/item', { method: 'DELETE', body });
}
