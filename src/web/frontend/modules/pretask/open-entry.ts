// pretask 入口的统一动作：入口声明了入口页就开插件页（draft/panel 同一条路），
// 否则由宿主按入口的 values 直接生成草稿正文。
import type { PretaskContext } from '@nx-kv/plugin-sdk';
import type { Model } from 'flexlayout-react';
import { api } from '../../api/client.js';
import { createTaskAndOpen } from '../task/create.js';
import { openPanel } from '../../workspace.js';
import { putPluginPageSession } from '../../plugin-host/session.js';
import { pretaskDraft } from './use-pretask.js';
import type { PretaskEntriesResult, PretaskEntry } from './types.js';

export function pluginPageHash(pluginId: string, pageId: string, sessionId?: string): string {
  const base = `#/plugin/${encodeURIComponent(pluginId)}/${encodeURIComponent(pageId)}`;
  return sessionId ? `${base}/${encodeURIComponent(sessionId)}` : base;
}

/**
 * 入口页（槽位 pretask.panel）：把 `ui.panel` 指向的插件页开在主区，session 里带完整入口上下文。
 *
 * draft 与 panel 两种 kind 走同一条路——它们本来就是同一个挂载点：同一张页、
 * 同一份 session、同一个路由。差别只在谁落任务：draft 的页填完槽调 `draft()`
 * 交给宿主 buildDraft，panel 的页自己调 `createDraft`。
 * 返回 false 表示这个入口没有声明入口页（由调用方决定是宿主直出草稿、还是不动作）。
 */
export function openEntryPage(
  entry: PretaskEntry,
  ctx: PretaskContext,
  navigate: (hash: string) => void,
): boolean {
  const pageId = String(entry.ui?.panel || '');
  if (!pageId) return false;
  const sessionId = putPluginPageSession({
    pluginId: entry.pluginId,
    pageId,
    entryId: entry.id,
    ctx,
    entry,
  });
  navigate(pluginPageHash(entry.pluginId, pageId, sessionId));
  return true;
}

/**
 * 无页面上下文的「＋ 新建页」（如侧栏仓库行）：按该 topic 的默认入口启动。
 * 面板入口直接进插件页；草稿入口生成正文并落草稿页。
 * #286 改口径：未显式配置默认入口时返回 false，调用方落空白任务页直接进编辑。
 */
export async function startDefaultEntry(input: {
  topicKey: string;
  repoKey?: string;
  cwd?: string;
  name?: string;
  navigate: (hash: string) => void;
  refreshLocal?: () => Promise<void>;
}): Promise<boolean> {
  const q = new URLSearchParams({ topic: input.topicKey });
  if (input.repoKey) q.set('repo', input.repoKey);
  const data = await api<PretaskEntriesResult>(`/api/pretask/entries?${q.toString()}`);
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  // #286 改口径：只有显式配置的默认入口才启动（面板入口进插件页 / 草稿入口生成正文）；
  // 未配置返回 false → 调用方落空白任务页直接进编辑，不再回落模板。
  const entry = data.defaultExplicit
    ? entries.find((e) => e.id === data.defaultEntryId)
    : undefined;
  if (!entry) return false;
  const ctx: PretaskContext = {
    topicKey: input.topicKey,
    repoKey: input.repoKey || '',
    cwd: input.cwd || '',
    dirKey: input.topicKey,
    // 侧栏仓库行 = 仓库语境；显式声明 repo，避免带组关联的 topic 被当成组页
    topic: {
      key: input.topicKey,
      name: input.name || '',
      kind: 'repo',
      cwd: input.cwd || '',
      repoKey: input.repoKey || '',
      groupKey: '',
      repoName: input.name || '',
      groupName: '',
      repoRoot: input.cwd || '',
    },
    location: { dirKey: input.topicKey },
  };
  if (openEntryPage(entry, ctx, input.navigate)) return true;
  // panel 入口没有入口页 = 声明残缺（面板无处可开），不回落草稿生成。
  if (entry.kind === 'panel') return false;
  const draft = await pretaskDraft(entry.id, entry.values || {}, {
    topic: input.topicKey,
    repo: input.repoKey || '',
  });
  const body = String(draft?.body || '');
  await createTaskAndOpen(
    { onNavigate: input.navigate, refreshLocal: input.refreshLocal },
    {
      text: body,
      title: String(draft?.title || ''),
      status: 'plan',
      dirKey: input.topicKey,
      cwd: input.cwd || '',
    },
  );
  return true;
}

/** 直接生成草稿正文（无 form 的 draft 入口）。 */
export async function draftBodyOf(entry: PretaskEntry, ctx: PretaskContext): Promise<string> {
  const d = await pretaskDraft(entry.id, entry.values || {}, {
    topic: ctx.topicKey,
    group: ctx.groupKey,
    repo: ctx.repoKey,
  });
  return String(d?.body || '');
}

/** 宿主级「配置新建页行为…」：打开默认入口 + 下拉范围面板。 */
export function openVisibilityPanel(
  model: Model | null | undefined,
  input: { scopeKey: string; label?: string; topic?: string; group?: string; repo?: string },
): void {
  if (!model) return;
  openPanel(model, {
    component: 'plugin-visibility',
    name: '新建页行为',
    config: {
      scopeKey: input.scopeKey,
      label: input.label || '',
      topic: input.topic || '',
      group: input.group || '',
      repo: input.repo || '',
    },
    location: 'center',
  });
}
