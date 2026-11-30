// nx-kv 插件 SDK：client 半侧契约（只给插件 UI 包用，宿主只提供实现）。
import type { ComponentType, ReactNode } from 'react';
import type { EntryView, PretaskContext, PretaskDraft } from './index.js';

export type {
  EntryView,
  PluginContextView,
  PluginFileView,
  PluginRepoView,
  PluginTreeEntry,
  PluginTreeView,
  PluginTopicInfo,
  PretaskContext,
  PretaskDraft,
} from './index.js';

/** 提交反馈的入参（宿主内部走 `localtask.reopen`，语义与任务页一致）。 */
export interface SubmitFeedbackOptions {
  /** 被反馈的任务号 */
  taskId: number | string;
  /** 反馈正文（markdown）。正文拼装由宿主做：标题取首句 + 父任务引用块 */
  feedback: string;
  /** reopen（验收反馈 / 要求修改，默认）或 comment（旁支批注，父任务保持活着） */
  kind?: 'reopen' | 'comment';
  /** 划选原文（kind='comment' 时的锚定） */
  quote?: string;
  attachments?: { id?: string; name?: string; type?: string; size?: number; url?: string }[];
}

/** 提交反馈的结果：总是**派生一条新任务**，父任务按状态保留或取代。 */
export interface SubmitFeedbackResult {
  /** 新任务号（0 = 服务端没回编号） */
  id: number;
  /** 新任务所在队列 key */
  key?: string;
  /** 新任务正文（服务端拼好的信封） */
  text?: string;
}

export interface OpenTaskOptions {
  task: number | string;
  /** 队列 key；缺省用当前上下文 */
  key?: string;
  /** 页签标题；缺省 `#<任务号>` */
  name?: string;
}

export interface PluginClientApi {
  pluginId: string;
  ctx: PretaskContext;
  /** entry-form 页面才有。 */
  entry?: EntryView;
  rpc<T = any>(method: string, params?: unknown): Promise<T>;
  /** 请求宿主 HTTP（只允许 /api/ 路径）；缺上下文时用它自行构造内容。 */
  host: {
    get<T = any>(path: string, params?: Record<string, string | number | boolean | null | undefined>): Promise<T>;
  };
  draft(entryId: string, values: Record<string, string>): Promise<PretaskDraft>;
  /**
   * 提交反馈：宿主调 `localtask.reopen`（事务、轮次号、父任务状态机都在服务端），
   * 成功后自动刷新面板列表。插件只负责收集文字，不碰正文拼装。
   */
  submitFeedback(opts: SubmitFeedbackOptions): Promise<SubmitFeedbackResult>;
  /** 打开一条已存在的任务（反馈派生的新任务就靠它跳过去）。 */
  openTask(opts: OpenTaskOptions): void;
  /**
   * 创建真实任务并打开编辑页（不再有内存草稿）。
   * status 默认 'pending'（中间页/面板完成即进队列）；传 'plan' 保留草稿态。
   * opts.project / opts.board：组场景下插件自选仓库时覆盖落点归属（缺省用 ctx）。
   */
  createDraft(
    draft: PretaskDraft,
    opts?: { submit?: boolean; project?: string; board?: string; status?: 'pending' | 'plan' },
  ): Promise<{ id: number; key?: string } | null>;
  navigate(hash: string): void;
  closePage(): void;
  toast(msg: string): void;
  /** 用宿主图标集渲染图标（插件页面标题等处复用，保持与侧栏 / dock 同一套图形）。 */
  renderIcon?: (name: string, size?: number) => ReactNode;
}

export interface PluginSidebarEntry {
  id: string;
  label: string;
  /** 覆盖插件级 icon；缺省用 PluginUiDefinition.icon。 */
  icon?: string;
  order?: number;
  /** 指向 pages 的 key。 */
  page: string;
}

export interface PluginUiDefinition {
  api: '^1' | string;
  /** 插件图标资产名（宿主 svghub）；侧栏条目缺省继承它。 */
  icon?: string;
  components: Record<string, ComponentType<any>>;
  pages?: Record<string, {
    title: string;
    /** 该页允许宿主提供「全屏」切换（覆盖整个工作区视口）。 */
    fullscreen?: boolean;
    /**
     * 落点区域：'right' = 右侧栏页签（与并发进程等面板并存互切，槽位 rail.panel）；
     * 缺省 = 主内容区（plugin.page）。宿主载入期校验：非法值按 main 处理并报错。
     */
    area?: 'main' | 'right';
  }>;
  sidebar?: PluginSidebarEntry[];
}

export interface PluginHostGlobal {
  api: string;
  registerPlugin(id: string, def: PluginUiDefinition): void;
}

declare global {
  interface Window {
    NxkvPluginHost?: PluginHostGlobal;
    NxkvReact?: unknown;
    NxkvReactDOM?: unknown;
    NxkvJsxRuntime?: unknown;
  }
}
