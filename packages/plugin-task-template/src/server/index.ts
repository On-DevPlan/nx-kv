// task-template 插件 server 入口：下拉入口、槽位草稿、模板 CRUD RPC、任务级模板绑定、存储迁移与旧数据导入。
import { definePlugin, paramsOf } from '@nx-kv/plugin-sdk';
import type { EntryView, PluginContext, PretaskDraft } from '@nx-kv/plugin-sdk';
import { renderTemplateBody } from './template.js';
import { NEWTASK_REF_BODY } from './builtin-body.js';
import { canUse } from './scope.js';
import { migrateStorage, STORAGE_VERSION } from './storage.js';
import {
  BUILTIN_ENTRY_ID,
  PLUGIN_ID,
  addTemplate as addTemplateRow,
  entryIdOf,
  importLegacy,
  listTemplates,
  readTaskTemplates,
  removeTemplate,
  reorderTemplates,
  rowsForEntries,
  slotsOfBody,
  taskTemplateViews,
  templateOfEntry,
  updateTemplate,
  varsOfRow,
  writeTaskTemplates,
  type TemplateSlot,
} from './templates.js';

function summaryOf(body: string): string {
  return String(body || '')
    .split('\n')
    .map((line) => line.trim().replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, ''))
    .find(Boolean)
    ?.slice(0, 60) || '';
}

function draftEntry(input: {
  entryId: string;
  label: string;
  description?: string;
  body: string;
  values: Record<string, string>;
  order: number;
  builtin: boolean;
}): EntryView & { slots: TemplateSlot[] } {
  const slots = slotsOfBody(input.body);
  return {
    id: input.entryId,
    pluginId: PLUGIN_ID,
    label: input.label,
    description: input.description,
    icon: 'list',
    kind: 'draft',
    order: input.order,
    builtin: input.builtin,
    slots,
    values: input.values,
    // 入口页 = 槽位 pretask.panel（draft 的填槽页与 panel 的自治页同一个挂载点）。
    ui: { row: 'entry-row', ...(slots.length ? { panel: 'entry-form' } : {}) },
  };
}

const TEMPLATE_BLOCK = `〔任务模板 · 任务 #{{task.id}}〕
本任务绑定了 {{templateCount}} 条模板，执行时必须同时遵守以下补充要求：
{{#each templates}}
## {{name}}
{{body}}
{{/each}}`;

function scopeText(scope: readonly string[]): string {
  if (scope.includes('*')) return '全局';
  return scope
    .map((item) => {
      if (item.startsWith('repo:')) return `仓库 ${item.slice('repo:'.length)}`;
      if (item.startsWith('topic:')) return `主题 ${item.slice('topic:'.length)}`;
      if (item.startsWith('group:')) return `组 ${item.slice('group:'.length)}`;
      return item;
    })
    .join(' / ');
}

export default definePlugin({
  id: PLUGIN_ID,
  version: '0.1.0',
  api: '^1',
  name: '任务模板',
  icon: 'template',
  description: '新建任务时的正文模板与槽位填写；内置 ref 生成 + 用户模板。',
  order: 10,
  defaultEnabled: true,
  storageVersion: STORAGE_VERSION,
  migrateStorage,
  async migrateLegacy(ctx, kind, payload) {
    if (kind === 'templates') importLegacy(ctx.storage, payload);
  },
  entries(ctx: PluginContext) {
    const out: EntryView[] = [
      draftEntry({
        entryId: BUILTIN_ENTRY_ID,
        label: 'ref 生成',
        description: '零知识起步：先摸仓库，再归档成一篇 ref',
        body: NEWTASK_REF_BODY,
        values: {},
        order: 0,
        builtin: true,
      }),
    ];
    for (const row of rowsForEntries(ctx.storage, ctx)) {
      const entryId = entryIdOf(row.id);
      out.push(
        draftEntry({
          entryId,
          label: row.name,
          description: summaryOf(row.body),
          body: row.body,
          values: varsOfRow(row.vars),
          order: Number(row.sort_order) + 1,
          builtin: false,
        }),
      );
    }
    // 管理页不进「新建页」下拉：它是插件自管理页，入口在左下角侧栏（插件自注册）。
    return out;
  },
  async buildDraft(ctx, entryId, values): Promise<PretaskDraft> {
    const hit = templateOfEntry(ctx.storage, entryId);
    if (!hit) throw new Error(`模板不存在：${entryId}`);
    return { body: renderTemplateBody(hit.body, values) };
  },
  // 任务编辑页底部 dock：给任意任务绑定多条已存在的模板，领取时渲染成补充要求。
  // 声明与具体任务无关；按任务取数放在 data(taskCtx)。
  gettask() {
    return [
      {
        id: 'templates',
        label: '任务模板',
        description: '绑定多条模板作为本任务的补充要求；支持全局 / 当前仓库两种作用域',
        tag: 'templates',
        order: 20,
        template: TEMPLATE_BLOCK,
        fields: [
          { key: 'templates', kind: 'list', label: '绑定的模板', desc: '每条含 name / body / scope' },
          { key: 'templates[].name', kind: 'string', label: '模板名' },
          { key: 'templates[].body', kind: 'text', label: '模板正文' },
          { key: 'templates[].scope', kind: 'string', label: '作用域' },
          { key: 'templateCount', kind: 'number', label: '模板数量' },
        ],
        ui: { panel: 'task-templates', title: '任务模板' },
        data(ctx) {
          const templates = taskTemplateViews(ctx.storage, ctx.task.id);
          if (!templates.length) return null;
          return {
            templateCount: templates.length,
            templates: templates.map((tpl) => ({
              name: tpl.name,
              body: renderTemplateBody(tpl.body, tpl.vars),
              scope: scopeText(tpl.scope),
            })),
          };
        },
      },
    ];
  },
  rpc: {
    async listTemplates(ctx) {
      return listTemplates(ctx.storage);
    },
    async addTemplate(ctx, raw) {
      const params = paramsOf(raw);
      const template = addTemplateRow(ctx.storage, params);
      return { template, ...listTemplates(ctx.storage) };
    },
    async updateTemplate(ctx, raw) {
      const params = paramsOf(raw);
      const template = updateTemplate(ctx.storage, params);
      return { template, ...listTemplates(ctx.storage) };
    },
    async removeTemplate(ctx, raw) {
      const params = paramsOf(raw);
      const result = removeTemplate(ctx.storage, params.id);
      return { ...result, ...listTemplates(ctx.storage) };
    },
    async reorder(ctx, raw) {
      const params = paramsOf(raw);
      reorderTemplates(ctx.storage, params.ids);
      return listTemplates(ctx.storage);
    },
    // dock 面板：只列当前上下文可见的模板（全局 + 当前仓库 / 主题 / 组）。
    async taskTemplatesList(ctx) {
      return { templates: listTemplates(ctx.storage).templates.filter((tpl) => canUse(tpl.scope, ctx)) };
    },
    async taskTemplatesGet(ctx, raw) {
      const p = paramsOf(raw);
      const taskKey = p.taskKey ?? p.taskId ?? '';
      if (taskKey === '') return { taskKey: '', ids: [] };
      return { taskKey: String(taskKey), ids: readTaskTemplates(ctx.storage, taskKey) };
    },
    async taskTemplatesSave(ctx, raw) {
      const p = paramsOf(raw);
      const taskKey = p.taskKey ?? p.taskId;
      if (taskKey === undefined || taskKey === null || taskKey === '') {
        throw new Error('需要 taskKey（真实任务号）');
      }
      return { taskKey: String(taskKey), ids: writeTaskTemplates(ctx.storage, taskKey, p.ids) };
    },
  },
});
