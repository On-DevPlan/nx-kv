// timecheck 的 prompt-plug-hook 调用口：组事件 → 经 core hook-bus 触发 → 收 rt。
//
// 插件宿主（modules/plugin）把「声明了 promptHook 的启用插件」注册成 provider；本文件只 import
// core/hook-bus，不 import 插件模块（模块间不互依）。没有 provider / 全部失败 → { rt: {} }，
// 模板里的 `{{#if rt.prompt}}` 走静态分支。
import { invokeHook } from '../../core/hook-bus.js';

export interface PromptHookOutcome {
  pluginId?: string;
  rt: Record<string, unknown>;
}

export async function invokePromptPlugHook(event: Record<string, unknown>): Promise<PromptHookOutcome> {
  try {
    // 路由插件要调外部模型（Jev 真机 1.4~6.9s，nx-sk 默认超时 8s）：总线预算必须大于插件
    // 自己配的超时（上限 15s），否则模型算完结果也被总线丢掉；预算 20s 兜底。
    const res = await invokeHook<{ pluginId?: string; rt?: Record<string, unknown> }>('prompt-plug-hook', event, {
      timeoutMs: 20000,
      onError: (id, err) =>
        console.warn(`[hook] prompt-plug-hook provider ${id} 失败: ${String((err as Error)?.message || err)}`),
    });
    const rt =
      res && res.rt && typeof res.rt === 'object' && !Array.isArray(res.rt) ? (res.rt as Record<string, unknown>) : {};
    return { ...(res?.pluginId ? { pluginId: res.pluginId } : {}), rt };
  } catch {
    return { rt: {} };
  }
}

function num(v: unknown, def = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

/** check 阶段事件（payload = checkGoalByKey 的返回） */
export function checkHookEvent(payload: any): Record<string, unknown> {
  const g = payload?.goal || {};
  return {
    phase: 'check',
    task: {
      id: num(payload?.task?.id),
      seq: num(payload?.task?.id),
      ...(payload?.task?.round !== undefined ? { round: num(payload.task.round) } : {}),
      text: String(payload?.task?.text || ''),
      topicKey: String(payload?.topicKey || ''),
      cwd: String(payload?.cwd || ''),
    },
    goal: {
      key: String(payload?.key || ''),
      durationSec: num(g.durationSec),
      startedAt: String(payload?.startedAt || g.startedAt || ''),
      deadline: String(payload?.deadline || g.deadline || ''),
      elapsedSec: num(payload?.elapsedSec ?? g.elapsedSec),
      remainingSec: num(payload?.remainingSec ?? g.remainingSec),
      overtimeSec: num(payload?.overtimeSec ?? g.overtimeSec),
      reached: !!payload?.reached,
      archived: !!payload?.archived,
      customPrompt: String(payload?.prompt || ''),
    },
    check: {
      summary: String(payload?.summary || ''),
      at: String(payload?.checkedAt || ''),
      count: num(payload?.totalChecks),
      ...(g.sinceLastCheckSec !== undefined ? { sinceLastCheckSec: num(g.sinceLastCheckSec) } : {}),
      history: Array.isArray(g.checks) ? g.checks : [],
    },
  };
}

/** claim 阶段事件（buildTaskDelivery 起表后） */
export function claimHookEvent(input: {
  task: any;
  topicKey?: unknown;
  cwd?: unknown;
  goal: any;
  goalKey?: unknown;
}): Record<string, unknown> {
  const task = input.task || {};
  const g = input.goal || {};
  return {
    phase: 'claim',
    task: {
      id: num(task.id),
      seq: num(task.seq ?? task.id),
      ...(task.round !== undefined ? { round: num(task.round) } : {}),
      text: String(task.text || ''),
      ...(task.status ? { status: String(task.status) } : {}),
      ...(input.topicKey ? { topicKey: String(input.topicKey) } : {}),
      ...(input.cwd ? { cwd: String(input.cwd) } : {}),
      ...(task.boardKey ? { boardKey: String(task.boardKey) } : {}),
      ...(task.repoKey ? { repoKey: String(task.repoKey) } : {}),
      ...(task.groupKey ? { groupKey: String(task.groupKey) } : {}),
    },
    goal: {
      key: String(input.goalKey || g.goalKey || ''),
      durationSec: num(g.durationSec),
      startedAt: String(g.startedAt || ''),
      deadline: String(g.deadline || ''),
      elapsedSec: num(g.elapsedSec),
      remainingSec: num(g.remainingSec),
      overtimeSec: num(g.overtimeSec),
      reached: !!g.reached,
      customPrompt: String(g.check || ''),
    },
  };
}

/** done 阶段事件（completeTask / closeTasks 门禁） */
export function doneHookEvent(input: { taskId: number; taskText?: string; goalKey: string; state: any }): Record<string, unknown> {
  const st = input.state || {};
  const g = st.goal || {};
  return {
    phase: 'done',
    task: {
      id: num(input.taskId),
      seq: num(input.taskId),
      text: String(input.taskText || ''),
      ...(g.topicKey ? { topicKey: String(g.topicKey) } : {}),
      ...(g.cwd ? { cwd: String(g.cwd) } : {}),
    },
    goal: {
      key: String(input.goalKey || ''),
      durationSec: num(g.durationSec),
      startedAt: String(g.startedAt || ''),
      deadline: String(g.deadline || ''),
      elapsedSec: num(st.elapsedSec),
      remainingSec: num(st.remainingSec),
      overtimeSec: num(st.overtimeSec),
      reached: !!st.reached,
      archived: !!g.archived,
      customPrompt: String(g.prompt || ''),
    },
  };
}
