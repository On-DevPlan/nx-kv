// PluginClientApi 的统一构造：插件整页（plugin-page）与任务页 dock 共用。
//
// 宿主只注入能力，不注入内部对象——插件拿到的是 ctx / rpc / host.get /
// submitFeedback / openTask / createDraft / navigate / toast 这组稳定接口。
//
// 写操作的边界（#feedback 插件化）：插件**不拼正文、不碰状态机**。
// submitFeedback 内部就走 `localtask.reopen`（与任务页、CLI 同一条 action），
// 轮次号 / 父任务 tombstone / superseded 链全部留在服务端。
import { createElement } from 'react';
import type {
  EntryView,
  OpenTaskOptions,
  PluginClientApi,
  PretaskContext,
  PretaskDraft,
  SubmitFeedbackOptions,
  SubmitFeedbackResult,
} from '@nx-kv/plugin-sdk/client';
import { Icon } from '../components/icons.jsx';
import { api } from '../api/client.js';
import { postReopen } from '../api/tasks.js';
import { createTaskAndOpen } from '../modules/task/create.js';
import { pluginRpc, pretaskDraft } from '../modules/pretask/use-pretask.js';

/** 插件页面 / dock 需要的宿主导航能力（AppValue 的结构子集）。 */
export interface PluginAppLike {
  openPage?: (spec: any) => void;
  onNavigate?: (hash: string) => void;
  refreshLocal?: () => Promise<void>;
}

export interface PluginApiOptions {
  pluginId: string;
  ctx: PretaskContext;
  /** 入口页面才有（gettask dock 没有 pretask 入口）。 */
  entry?: EntryView;
  app: PluginAppLike;
  toast: (msg: string) => void;
  /** 关闭当前插件页（dock 场景传空实现：没有可关的页）。 */
  closePage: () => void;
  /** createDraft 成功后回调（插件页用来释放 session；dock 不需要）。 */
  onDraftCreated?: () => void;
}

/** 构造一份插件可用的 PluginClientApi。 */
export function buildPluginClientApi({
  pluginId,
  ctx,
  entry,
  app,
  toast,
  closePage,
  onDraftCreated,
}: PluginApiOptions): PluginClientApi {
  const createDraft = async (
    draft: PretaskDraft,
    opts?: { submit?: boolean; project?: string; board?: string; status?: 'pending' | 'plan' },
  ): Promise<{ id: number; key?: string } | null> => {
    const body = String(draft?.body || '');
    if (!body.trim()) {
      toast('草稿为空');
      return null;
    }
    const groupId = String(ctx.groupId || '');
    const dirKey = String(ctx.dirKey || ctx.topicKey || '');
    const board = String(opts?.board || ctx.board || groupId);
    const project = String(opts?.project || ctx.project || '');
    // 插件中间页 / 面板完成默认直接进入待领取；显式 status:'plan' 才创建草稿。
    const status = opts?.status || 'pending';
    const created = await createTaskAndOpen(
      { openPage: app.openPage, onNavigate: app.onNavigate, refreshLocal: app.refreshLocal },
      {
        text: body,
        title: String(draft?.title || ''),
        status,
        ...(groupId ? { groupId, board, project } : { dirKey, cwd: String(ctx.cwd || '') }),
      },
    );
    onDraftCreated?.();
    return created;
  };

  return {
    pluginId,
    ctx,
    entry,
    rpc: (method, params) => pluginRpc(pluginId, method, params, ctx),
    host: {
      get: async (path, params) => {
        if (!path.startsWith('/api/')) throw new Error('host.get 只允许 /api/ 路径');
        const q = new URLSearchParams();
        for (const [k, v] of Object.entries(params || {})) {
          if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
        }
        return api(`${path}${q.size ? `${path.includes('?') ? '&' : '?'}${q.toString()}` : ''}`);
      },
    },
    submitFeedback: async ({
      taskId,
      feedback,
      kind,
      quote,
      attachments,
    }: SubmitFeedbackOptions): Promise<SubmitFeedbackResult> => {
      const id = Number(taskId);
      if (!Number.isFinite(id) || id <= 0) throw new Error('submitFeedback：taskId 必须是任务号');
      const body = String(feedback ?? '').trim();
      if (!body) throw new Error('submitFeedback：反馈正文为空');
      // 与任务页 / CLI 同一个 action：正文拼装、轮次号、父任务状态机都在服务端。
      const res = await postReopen({
        ...(ctx.cwd ? { cwd: String(ctx.cwd) } : {}),
        id,
        kind: kind || 'reopen',
        feedback: body,
        ...(quote ? { quote: String(quote) } : {}),
        ...(attachments && attachments.length ? { attachments } : {}),
      });
      // 新任务已落库：先刷面板列表，调用方再决定要不要跳过去（openTask）。
      await app.refreshLocal?.();
      const newId = Number(res?.task?.id ?? res?.id ?? 0);
      return {
        id: Number.isFinite(newId) ? newId : 0,
        ...(res?.key ? { key: String(res.key) } : {}),
        ...(res?.task?.text ? { text: String(res.task.text) } : {}),
      };
    },
    openTask: ({ task, key, name }: OpenTaskOptions) => {
      const seq = String(task);
      const dirKey = String(key || ctx.topicKey || ctx.dirKey || '');
      app.openPage?.({
        ...(dirKey ? { dirKey } : {}),
        task: seq,
        name: String(name || `#${seq}`),
      });
    },
    draft: (entryId, values) =>
      pretaskDraft(entryId, values, { topic: ctx.topicKey, group: ctx.groupKey, repo: ctx.repoKey }),
    createDraft,
    navigate: (hash) => app.onNavigate?.(hash),
    closePage,
    toast,
    // 插件页面标题等处复用宿主图标集：与侧栏 / dock / 状态栏同一套图形。
    renderIcon: (name, size = 14) => createElement(Icon, { name, size, title: undefined }),
  };
}
