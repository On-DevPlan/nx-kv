// router 插件：prompt-plug-hook 的 provider —— 每轮 timecheck 从**本仓库的路由节点**里选一条。
//
// 宿主（goals）在 check 后经 core hook-bus 调到这里：读任务 / 目标 / 检查历史 / 宿主采集的证据，
// 按设置里的策略决策（rule 规则兜底 / jev systemOne / openai 兼容），把节点内容作为 rt 返回；
// 节点是数据（repo 级可增删改），决策流水存插件自己的表。
import { definePlugin, paramsOf } from '@nx-kv/plugin-sdk';
import type { PromptHookEvent, PromptHookResult } from '@nx-kv/plugin-sdk';
import {
  appendDecision,
  lastDecision,
  listDecisions,
  migrateStorage,
  publicSettingsOf,
  readSettings,
  STORAGE_VERSION,
  writeSettings,
} from './storage.js';
import {
  decisionNodes,
  deleteNode,
  nodesForUi,
  saveNode,
  seedDefaultNodes,
  type RouterNodeInput,
} from './nodes.js';
import { modelDecision, ruleDecision } from './route.js';

function nodeInputOf(raw: unknown): RouterNodeInput | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as RouterNodeInput) : null;
}

export default definePlugin({
  id: 'router',
  version: '0.2.0',
  api: '^1',
  name: '时间目标路由',
  description: '按仓库维护路由节点；每轮 timecheck 用规则或 Jev/OpenAI 兼容模型选一个节点，写进本轮提示词。',
  icon: 'send',
  order: 15,
  defaultEnabled: true,
  storageVersion: STORAGE_VERSION,
  migrateStorage,

  async promptHook(ctx, event: PromptHookEvent): Promise<PromptHookResult | null> {
    // 只在 check 阶段路由：claim / done 段目前不消费 rt（同一 hook 留着，以后可扩）。
    if (event.phase !== 'check') return null;
    if (!event.goal || !event.task) return null;
    const taskId = Number(event.task.id) || 0;
    if (!taskId) return null;
    const repoKey = String(event.task.repoKey || '');

    const settings = readSettings(ctx.storage);
    const { nodes, source } = decisionNodes(ctx.storage, repoKey);
    if (!nodes.length) return null;
    const prev = lastDecision(ctx.storage, taskId);
    const prevRoute = prev?.route || null;

    let decision = await modelDecision(settings, event, nodes, prevRoute);
    if (!decision) decision = ruleDecision(event, nodes, prevRoute);
    // 节点全禁用 / 规则也选不出 → 本轮不注入路由（不回落出厂默认，尊重显式关闭）。
    if (!decision) return null;

    appendDecision(ctx.storage, {
      taskId,
      at: Date.now(),
      checkCount: Number(event.check?.count) || 0,
      route: decision.route,
      reason: decision.reason,
      source: decision.source,
      directive: decision.directive,
      forbid: decision.forbid,
      prompt: decision.prompt,
      evidenceHead: String(event.evidence?.head || ''),
      evidenceChanged: Array.isArray(event.evidence?.changedFiles) ? event.evidence!.changedFiles.length : 0,
    });

    return {
      rt: {
        plugin: 'router',
        prompt: decision.prompt,
        route: {
          id: decision.route,
          reason: decision.reason,
          directive: decision.directive,
          forbid: decision.forbid,
        },
        data: {
          source: decision.source,
          strategy: settings.strategy,
          nodesSource: source,
          prevRoute: prevRoute || '',
          checkCount: Number(event.check?.count) || 0,
        },
      },
    };
  },

  // 任务编辑页底部 dock：只占 tab，不往交付提示词塞区块（data 恒 null → 不出段）
  gettask() {
    return [
      {
        id: 'route-dock',
        label: '路由',
        description: '管理本仓库的路由节点，查看每次 timecheck 的决策',
        tag: 'route',
        order: 50,
        template: '{{#if note}}{{note}}{{/if}}',
        fields: [{ key: 'note', kind: 'text', label: '说明' }],
        ui: { panel: 'router-dock', title: '路由' },
        data: () => null,
      },
    ];
  },

  rpc: {
    async settingsGet(ctx) {
      return publicSettingsOf(readSettings(ctx.storage));
    },
    async settingsSave(ctx, raw) {
      return publicSettingsOf(writeSettings(ctx.storage, paramsOf(raw)));
    },
    async nodesList(ctx, raw) {
      const p = paramsOf(raw);
      const repoKey = String(p.repoKey || '');
      // UI 要看到禁用项（否则没法重新启用），所以用 nodesForUi 而不是决策视图。
      const { nodes, source } = nodesForUi(ctx.storage, repoKey);
      return { repoKey, nodes, source };
    },
    async nodesSave(ctx, raw) {
      const p = paramsOf(raw);
      const repoKey = String(p.repoKey || '');
      const node = nodeInputOf(p.node);
      if (!node) throw new Error('需要 node（节点内容）');
      return { repoKey, node: saveNode(ctx.storage, repoKey, node) };
    },
    async nodesDelete(ctx, raw) {
      const p = paramsOf(raw);
      const repoKey = String(p.repoKey || '');
      const id = Number(p.id) || 0;
      if (id <= 0) throw new Error('需要节点 id');
      return { repoKey, id, deleted: deleteNode(ctx.storage, repoKey, id) };
    },
    async nodesSeed(ctx, raw) {
      const p = paramsOf(raw);
      const repoKey = String(p.repoKey || '');
      const seeded = seedDefaultNodes(ctx.storage, repoKey);
      const { nodes } = nodesForUi(ctx.storage, repoKey);
      return { repoKey, ...seeded, nodes };
    },
    async decisions(ctx, raw) {
      const p = paramsOf(raw);
      const taskId = Number(p.taskId ?? 0);
      if (!Number.isFinite(taskId) || taskId <= 0) return { taskId: 0, decisions: [] };
      return { taskId, decisions: listDecisions(ctx.storage, taskId, Number(p.limit) || 20) };
    },
  },
});
