// 插件 UI 注册表：插件 client bundle 通过 window.NxkvPluginHost.registerPlugin 自注册。
// 宿主只认 components / pages / sidebar；组件由插件包提供。
import { useSyncExternalStore } from 'react';
import type { ComponentType } from 'react';
import type { PluginSidebarEntry, PluginUiDefinition } from '@nx-kv/plugin-sdk/client';
import { PAGE_AREAS } from './slots.js';

const definitions = new Map<string, PluginUiDefinition>();
const enabledPlugins = new Set<string>();
/** 插件 hook UI 点位的隐藏表：pluginId → 隐藏的 key 集合（sidebar:<id> / dock:<localId> / toolbar:<localId> / pretask:<localId>）。 */
const hiddenHooks = new Map<string, Set<string>>();
const listeners = new Set<() => void>();
let version = 0;

function emit(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function registerPluginUi(pluginId: string, def: PluginUiDefinition): void {
  if (!def || typeof def !== 'object' || !def.components) {
    console.warn(`[plugin-ui] ${pluginId} 注册内容非法`);
    return;
  }
  if (!def.api || !/^\^1(\.|$)/.test(String(def.api))) {
    console.warn(`[plugin-ui] ${pluginId} 的 api 版本不兼容：${String(def.api)}`);
    return;
  }
  // 载入期闭合校验（槽位契约，目录见 ./slots.js）：剥离坏条目、保留合法条目，
  // 问题明细打 console.error——错误在载入瞬间可见，不等到运行时白屏提示。
  const problems: string[] = [];
  const pages: PluginUiDefinition['pages'] = {};
  for (const [pageId, page] of Object.entries(def.pages || {})) {
    if (!(pageId in def.components)) {
      problems.push(`pages['${pageId}'] 在 components 表里没有同名组件——该页已剥离`);
      continue;
    }
    const area = (page as { area?: unknown }).area;
    if (area !== undefined && !PAGE_AREAS.includes(String(area))) {
      problems.push(`pages['${pageId}'].area='${String(area)}' 不在目录（允许 ${PAGE_AREAS.join('/')}）——按 main 落主区`);
      pages[pageId] = { ...page, area: undefined };
      continue;
    }
    pages[pageId] = page as NonNullable<PluginUiDefinition['pages']>[string];
  }
  const sidebar = (def.sidebar || []).filter((entry) => {
    const ok = !!pages[entry.page];
    if (!ok) problems.push(`sidebar['${entry.id}'] 指向不存在的页面 '${entry.page}'——该条目已剥离`);
    return ok;
  });
  if (problems.length) {
    console.error(`[plugin-ui] ${pluginId} 声明校验（${problems.length} 处，已剥离/降级）：\n- ${problems.join('\n- ')}`);
  }
  definitions.set(pluginId, { ...def, pages, sidebar });
  emit();
}

export function setEnabledPluginUi(ids: readonly string[]): void {
  enabledPlugins.clear();
  for (const id of ids) enabledPlugins.add(id);
  emit();
}

/** 由 /api/plugins 的 hiddenHooks 同步；空数组的插件不占表项。 */
export function setHiddenPluginHooks(map: Record<string, readonly string[]>): void {
  hiddenHooks.clear();
  for (const [pluginId, keys] of Object.entries(map || {})) {
    if (!Array.isArray(keys) || !keys.length) continue;
    hiddenHooks.set(pluginId, new Set(keys.map(String)));
  }
  emit();
}

/** 该插件的这个 hook 点位是否被用户隐藏（非 React 读法，给非组件路径用）。 */
export function pluginHookHidden(pluginId: string, hookKey: string): boolean {
  return hiddenHooks.get(pluginId)?.has(hookKey) ?? false;
}

/** React 订阅版：hook 开关变化后组件跟着重渲染。 */
export function usePluginHookHidden(pluginId: string, hookKey: string): boolean {
  usePluginUiVersion();
  return pluginHookHidden(pluginId, hookKey);
}

export function usePluginUiVersion(): number {
  return useSyncExternalStore(subscribe, () => version, () => 0);
}

export function pluginUiOf(pluginId: string): PluginUiDefinition | undefined {
  return definitions.get(pluginId);
}

export function usePluginComponent(pluginId: string, componentId: string | undefined): ComponentType<any> | null {
  usePluginUiVersion();
  if (!componentId) return null;
  return definitions.get(pluginId)?.components?.[componentId] || null;
}

export interface PluginSidebarView {
  pluginId: string;
  entry: PluginSidebarEntry;
  title: string;
  /** 条目自己的 icon → 插件级 icon → 空（调用方回退默认）。 */
  icon: string;
}

export function usePluginSidebar(): PluginSidebarView[] {
  usePluginUiVersion();
  const out: PluginSidebarView[] = [];
  for (const [pluginId, def] of definitions) {
    if (!enabledPlugins.has(pluginId)) continue;
    for (const entry of def.sidebar || []) {
      if (pluginHookHidden(pluginId, `sidebar:${entry.id}`)) continue;
      out.push({
        pluginId,
        entry,
        title: def.pages?.[entry.page]?.title || entry.label,
        icon: entry.icon || def.icon || '',
      });
    }
  }
  out.sort((a, b) => (a.entry.order ?? 100) - (b.entry.order ?? 100) || a.entry.label.localeCompare(b.entry.label));
  return out;
}

export function pluginPageTitle(pluginId: string, pageId: string): string {
  return definitions.get(pluginId)?.pages?.[pageId]?.title || '';
}
