// router 插件：prompt-plug-hook 的 provider —— 每轮 timecheck 从**本仓库的路由节点**里选一条。
//
// 宿主（goals）在 check 后经 core hook-bus 调到这里：读任务 / 目标 / 检查历史 / 宿主采集的证据，
// 按设置里的策略决策（rule 规则兜底 / jev systemOne / openai 兼容），把节点内容作为 rt 返回。
//
// #315：每条决策都落输入上下文，并在下一轮开始时把「上一轮之后实际发生了什么」回写到上一行。
// #322：输入上下文精简成三样——原始任务 / 之前的反馈历史 / 本轮反馈（别的结构化字段对
// 没有上下文的模型没意义）；完整的输出提示词（rt.prompt）留在 prompt 列，日志里也看得到。
import { definePlugin, paramsOf } from '@nx-kv/plugin-sdk';
import type { PromptHookEvent, PromptHookResult } from '@nx-kv/plugin-sdk';
import {
  appendDecision,
  decisionStats,
  lastDecision,
  listDecisions,
  listRecentDecisions,
  mergeSettings,
  migrateStorage,
  publicSettingsOf,
  readSettings,
  STORAGE_VERSION,
  updateDecisionOutcome,
  writeSettings,
  type SettingsPatch,
} from './storage.js';
import {
  decisionNodes,
  deleteNode,
  nodesForUi,
  saveNode,
  seedDefaultNodes,
  type RouterNodeInput,
} from './nodes.js';
import { modelDecision, probeModel as probeModelConfig, ruleDecision, type PrevOutcome } from './route.js';

function nodeInputOf(raw: unknown): RouterNodeInput | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as RouterNodeInput) : null;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * 决策时的输入上下文（落 context_json）。只留对「这一轮该做什么」真正有用的三样：
 * 原始任务 / 之前的反馈历史 / 这一轮的反馈——别的结构化字段（goal 数值、evidence HEAD、
 * params、候选节点……）对没有上下文的模型没有意义，也不再往日志里堆。
 */
function contextOf(event: PromptHookEvent): Record<string, unknown> {
  const check = event.check || null;
  const history = Array.isArray(check?.history)
    ? check.history.map((h) => String(h.summary || '').trim()).filter(Boolean)
    : [];
  return {
    task: truncate(String(event.task?.text || '').trim(), 2000),
    history: history.map((x) => truncate(x, 1000)),
    feedback: truncate(String(check?.summary || '').trim(), 1000),
  };
}

/** 上一轮决策之后「实际发生了什么」：证据有没有动 + 本轮自报 summary。 */
function outcomeOf(prev: { evidenceHead: string; evidenceChanged: number } | null, event: PromptHookEvent): PrevOutcome {
  const head = String(event.evidence?.head || '');
  const changed = Array.isArray(event.evidence?.changedFiles) ? event.evidence!.changedFiles.length : 0;
  const progressed = prev ? (!!head && head !== prev.evidenceHead) || changed !== prev.evidenceChanged : false;
  return {
    progressed,
    nextSummary: truncate(String(event.check?.summary || ''), 400),
    newCommits: prev && head !== prev.evidenceHead ? 1 : 0,
  };
}

export default definePlugin({
  id: 'router',
  version: '0.3.0',
  api: '^1',
  name: '时间目标路由',
  description: '按仓库维护路由节点；每轮 timecheck 用规则或 Jev/OpenAI 兼容模型选一个节点，写进本轮提示词；决策日志带完整输入上下文。',
  icon: 'send',
  order: 15,
  defaultEnabled: true,
  storageVersion: STORAGE_VERSION,
  migrateStorage,

  async promptHook(ctx, event: PromptHookEvent): Promise<PromptHookResult | null> {
    // check 与 done 都路由：模板里不再做 action 判断，done 门禁的「下一步做什么」也由插件给。
    if (event.phase !== 'check' && event.phase !== 'done') return null;
    if (!event.goal || !event.task) return null;
    const taskId = Number(event.task.id) || 0;
    if (!taskId) return null;
    const repoKey = String(event.task.repoKey || '');
    const topicKey = String(event.task.topicKey || '');

    const settings = readSettings(ctx.storage);
    const { nodes, source } = decisionNodes(ctx.storage, repoKey);
    if (!nodes.length) return null;
    const prev = lastDecision(ctx.storage, taskId);
    const prevRoute = prev?.route || null;

    // 决策 → 结果闭环：把上一轮之后实际发生的事回写进上一行（只回写一次：outcome 为空时）。
    let prevOutcome: PrevOutcome | null = null;
    if (prev && prev.id > 0) {
      prevOutcome = outcomeOf(prev, event);
      if (!prev.outcomeJson) {
        updateDecisionOutcome(
          ctx.storage,
          prev.id,
          JSON.stringify({
            at: Date.now(),
            progressed: prevOutcome.progressed,
            nextSummary: prevOutcome.nextSummary,
            head: String(event.evidence?.head || ''),
            changed: Array.isArray(event.evidence?.changedFiles) ? event.evidence!.changedFiles.length : 0,
          }),
        );
      }
    }

    const modelRes = await modelDecision(settings, event, nodes, prevRoute);
    let decision = modelRes.decision;
    if (!decision) decision = ruleDecision(event, nodes, prevRoute);
    // 节点全禁用 / 规则也选不出 → 本轮不注入路由（不回落出厂默认，尊重显式关闭）。
    if (!decision) return null;

    const candidates = nodes.map((n) => n.key);
    const contextJson = truncate(JSON.stringify(contextOf(event)), 20000);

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
      repoKey,
      topicKey,
      taskText: truncate(String(event.task.text || ''), 2000),
      strategy: settings.strategy,
      nodesSource: source,
      candidates,
      contextJson,
      latencyMs: modelRes.latencyMs,
      modelError: modelRes.error,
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
          candidates,
          latencyMs: modelRes.latencyMs,
          modelError: modelRes.error,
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
    /** 连通性测试：用表单当前值（未保存也能测）发一次最小请求；apiKey 留空 = 沿用已存的。 */
    async probeModel(ctx, raw) {
      const p = paramsOf(raw);
      const patch: SettingsPatch = {
        ...(p.strategy !== undefined ? { strategy: p.strategy } : {}),
        ...(p.baseUrl !== undefined ? { baseUrl: p.baseUrl } : {}),
        ...(p.model !== undefined ? { model: p.model } : {}),
        ...(p.apiKey !== undefined && String(p.apiKey).trim() !== '' ? { apiKey: p.apiKey } : {}),
        ...(p.timeoutMs !== undefined ? { timeoutMs: p.timeoutMs } : {}),
      };
      return probeModelConfig(mergeSettings(readSettings(ctx.storage), patch));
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
    /** 设置页的「决策日志」：跨任务最近 N 条 + 概览统计（可按仓库过滤）。 */
    async decisionsRecent(ctx, raw) {
      const p = paramsOf(raw);
      const repoKey = String(p.repoKey || '');
      const limit = Number(p.limit) || 30;
      return {
        repoKey,
        stats: decisionStats(ctx.storage, repoKey),
        decisions: listRecentDecisions(ctx.storage, limit, repoKey),
      };
    },
  },
});
