// prompt-plug-hook 分发器（插件侧）：把启用且激活成功的、声明了 promptHook 的插件按 order 依次调用。
//
// 宿主（goals / claim / localtask）通过 core/hook-bus 的 invokeHook('prompt-plug-hook', event) 触发；
// 本文件补上进程内 host 句柄（file/tree/gitSummary，不依赖 serve）与可选的 hostBaseUrl，
// 返回第一个给出非空 rt 的插件结果；全失败/超时 → null，调用方走静态模板兜底。
import { execFileSync } from 'node:child_process';
import type { PluginHookHost, PromptHookEvent, PromptHookTask } from '@nx-kv/plugin-sdk';
import { DEFAULT_PORT } from '../../core/paths.js';
import { activePluginsForHook } from './host.js';
import { listRepoTree, readRepoFile } from './fs.js';
import { repoRowOf } from './context.js';

export interface PromptHookOutcome {
  pluginId: string;
  rt: Record<string, unknown>;
  stop: boolean;
}

export interface PromptHookInput {
  phase?: 'claim' | 'check' | 'done';
  task?: Record<string, unknown> | null;
  goal?: Record<string, unknown> | null;
  check?: Record<string, unknown> | null;
  params?: Record<string, string>;
  [key: string]: unknown;
}

function git(root: string, args: string[]): string {
  try {
    return execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/** 仓库 git 摘要：HEAD、时间窗内提交、变更文件（含工作区改动）；非 git 仓库 → 空结构 */
export function gitSummaryOf(root: string, sinceMs?: number): {
  head: string;
  commits: Array<{ sha: string; short: string; at: string; subject: string }>;
  changedFiles: string[];
} {
  if (!root) return { head: '', commits: [], changedFiles: [] };
  const head = git(root, ['rev-parse', '--short', 'HEAD']);
  const sinceArg = Number.isFinite(Number(sinceMs)) && Number(sinceMs) > 0
    ? `--since=${new Date(Number(sinceMs)).toISOString()}`
    : '--since=24 hours ago';
  const commits = git(root, ['log', sinceArg, '-n', '50', '--format=%H\t%h\t%aI\t%s'])
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [sha = '', short = '', at = '', ...rest] = line.split('\t');
      return { sha, short, at, subject: rest.join('\t') };
    });
  const committed = git(root, ['log', sinceArg, '-n', '50', '--name-only', '--format='])
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const dirty = git(root, ['status', '--porcelain'])
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.slice(3).trim())
    .filter(Boolean);
  const changedFiles = [...new Set([...committed, ...dirty])];
  return { head, commits, changedFiles };
}

function repoKeyOf(input: PromptHookInput): string {
  const t = (input.task || {}) as Record<string, unknown>;
  return String(t.repoKey || '');
}

function buildHost(input: PromptHookInput, repoKey: string): PluginHookHost {
  const root = repoKey ? String(repoRowOf(repoKey)?.path || '') : '';
  const goalStart = Date.parse(String((input.goal as Record<string, unknown> | null)?.startedAt || '').replace(' ', 'T'));
  const sinceMs = Number.isFinite(goalStart) ? goalStart : undefined;
  return {
    file: (path, opts) => Promise.resolve(readRepoFile({ repoKey, path, maxBytes: opts?.maxBytes })),
    tree: (prefix, opts) => Promise.resolve(listRepoTree({ repoKey, path: prefix, showHidden: opts?.showHidden })),
    gitSummary: (since) => Promise.resolve(gitSummaryOf(root, since ?? sinceMs)),
  };
}

/** serve 是否在跑：只探默认端口的 /api/health（300ms）；不在 → undefined（默认路径不依赖 HTTP） */
async function probeHostBaseUrl(): Promise<string | undefined> {
  const env = process.env.NX_KV_HOST_BASE_URL;
  if (env) return env;
  try {
    const origin = `http://127.0.0.1:${DEFAULT_PORT}`;
    const res = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(300) });
    if (res.ok) return origin;
  } catch {
    /* 没有 serve：保持 undefined */
  }
  return undefined;
}

/** 插件侧 provider 实现：按 order 依次调 promptHook，第一个给出 rt 的生效。 */
export async function invokePluginPromptHooks(input: PromptHookInput): Promise<PromptHookOutcome | null> {
  const t = (input.task || {}) as Record<string, unknown>;
  const topicCtx = {
    ...(t.topicKey ? { topicKey: String(t.topicKey) } : {}),
    ...(t.cwd ? { cwd: String(t.cwd) } : {}),
    ...(t.repoKey ? { repoKey: String(t.repoKey) } : {}),
    ...(t.groupKey ? { groupKey: String(t.groupKey) } : {}),
    ...(t.id !== undefined && t.id !== null ? { location: { taskId: String(t.id) } } : {}),
  };
  let active: Awaited<ReturnType<typeof activePluginsForHook>>;
  try {
    active = await activePluginsForHook(topicCtx);
  } catch (e) {
    console.warn(`[plugin] prompt-plug-hook 取插件失败: ${String((e as Error)?.message || e)}`);
    return null;
  }
  const candidates = active
    .filter(({ plugin }) => typeof plugin.promptHook === 'function')
    .sort((a, b) => (Number(a.plugin.order) || 100) - (Number(b.plugin.order) || 100) || a.plugin.id.localeCompare(b.plugin.id));
  if (!candidates.length) return null;

  // 证据由宿主采（不是 agent 自报）：工作区 git 摘要（按目标起始时间开窗；没有 repoKey 时用 cwd）
  const repoKey = repoKeyOf(input) || String(active[0]?.ctx.repoKey || '');
  const host = buildHost(input, repoKey);
  const hostBaseUrl = await probeHostBaseUrl();
  const root = (repoKey ? String(repoRowOf(repoKey)?.path || '') : '') || String(t.cwd || '');
  const goalStart = Date.parse(String((input.goal as Record<string, unknown> | null)?.startedAt || '').replace(' ', 'T'));
  const evidence = gitSummaryOf(root, Number.isFinite(goalStart) ? goalStart : undefined);
  const event: PromptHookEvent = {
    ...(input as Omit<PromptHookEvent, 'hook' | 'phase'>),
    hook: 'prompt-plug-hook',
    phase: input.phase || 'check',
    task: input.task
      ? ({ ...(input.task as unknown as PromptHookTask), ...(repoKey ? { repoKey } : {}) } as PromptHookTask)
      : input.task,
    evidence,
    host,
    ...(hostBaseUrl ? { hostBaseUrl } : {}),
  };
  for (const { plugin, ctx } of candidates) {
    try {
      const res = await plugin.promptHook!(ctx, event);
      if (!res || typeof res !== 'object') continue;
      const rt = res.rt && typeof res.rt === 'object' && !Array.isArray(res.rt) ? (res.rt as Record<string, unknown>) : {};
      if (Object.keys(rt).length || res.stop) return { pluginId: plugin.id, rt, stop: !!res.stop };
    } catch (e) {
      console.warn(`[plugin:${plugin.id}] promptHook 失败: ${String((e as Error)?.message || e)}`);
    }
  }
  return null;
}
