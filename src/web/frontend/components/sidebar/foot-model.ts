// sfoot 条目模型（#314）——纯函数，无 React / DOM。
// 两类条目：插件页（注册表来）、内置页（仓库管理）。
// 落点与 order/namespaces 同一份 prefs：footOrder = 全部条目的显示序（含已上移成选项卡的，
// 移回底部时回到原位），footTabs = 已上移为选项卡的条目（数组序 = 选项卡序），
// footMore = #328 已「移入更多」的条目（从 sfoot 隐藏，经 sfoot 底部的「…」面板访问）。
// #351：编辑态与「自定义侧边栏」开关整体下线——常态即可拖拽排序；
// 存量 prefs 里的 'customize' id 由 orderFoot / splitFoot 的失效 id 自愈逻辑丢弃。
import type { PluginSidebarView } from '../../plugin-host/registry.js';
import type { AppRoute, Prefs } from '../../types.js';

export interface FootItem {
  /** 稳定 id：插件 = `plugin:<pluginId>:<page>`，内置 = 'repos' */
  id: string;
  label: string;
  icon: string;
  /** 跳转 hash */
  hash?: string;
  pluginId?: string;
  page?: string;
}

/** 内置条目：仓库管理。 */
export const FOOT_REPOS = 'repos';

export function footItemId(pluginId: string, page: string): string {
  return `plugin:${pluginId}:${page}`;
}

/** 默认序：插件条目（注册表序）→ 仓库管理。 */
export function buildFootItems(plugins: readonly PluginSidebarView[]): FootItem[] {
  const out: FootItem[] = plugins.map(({ pluginId, entry, icon }) => ({
    id: footItemId(pluginId, entry.page),
    label: entry.label,
    icon: icon || 'list',
    hash: `#/plugin/${encodeURIComponent(pluginId)}/${encodeURIComponent(entry.page)}`,
    pluginId,
    page: entry.page,
  }));
  out.push({ id: FOOT_REPOS, label: '仓库管理', icon: 'repo', hash: '#/repos' });
  return out;
}

/** 按 prefs.footOrder 排；未登记的（新插件 / 旧存盘）按默认序追加在后面。 */
export function orderFoot(items: readonly FootItem[], order?: readonly string[]): FootItem[] {
  const byId = new Map(items.map((it) => [it.id, it]));
  const out: FootItem[] = [];
  const seen = new Set<string>();
  for (const id of order || []) {
    const it = byId.get(id);
    if (!it || seen.has(id)) continue;
    out.push(it);
    seen.add(id);
  }
  for (const it of items) {
    if (seen.has(it.id)) continue;
    out.push(it);
  }
  return out;
}

/** 拆成「选项卡条」「仍在 sfoot 的条目」与「更多」三份；footTabs / footMore 里已失效的 id 自动丢弃。 */
export function splitFoot(
  items: readonly FootItem[],
  tabs?: readonly string[],
  more?: readonly string[]
): { tabs: FootItem[]; foot: FootItem[]; more: FootItem[] } {
  const byId = new Map(items.map((it) => [it.id, it]));
  const tabItems: FootItem[] = [];
  const tabSet = new Set<string>();
  for (const id of tabs || []) {
    const it = byId.get(id);
    if (!it || tabSet.has(id)) continue;
    tabItems.push(it);
    tabSet.add(id);
  }
  // #328：「更多」条目——同 id 同时出现在 footTabs 与 footMore 时选项卡优先（脏数据自愈）
  const moreItems: FootItem[] = [];
  const moreSet = new Set<string>();
  for (const id of more || []) {
    const it = byId.get(id);
    if (!it || tabSet.has(id) || moreSet.has(id)) continue;
    moreItems.push(it);
    moreSet.add(id);
  }
  return {
    tabs: tabItems,
    more: moreItems,
    foot: items.filter((it) => !tabSet.has(it.id) && !moreSet.has(it.id)),
  };
}

/** 上移至选项卡：从 sfoot 消失，追加到选项卡条末尾。 */
export function promoteToTab(prefs: Partial<Prefs>, id: string): Partial<Prefs> {
  const next = (prefs.footTabs || []).filter((x) => x !== id);
  next.push(id);
  return { footTabs: next };
}

/** 移回底部：选项卡消失，回到 footOrder 里它原来的位置。 */
export function demoteToFoot(prefs: Partial<Prefs>, id: string): Partial<Prefs> {
  return { footTabs: (prefs.footTabs || []).filter((x) => x !== id) };
}

/** #328 移入更多：从 sfoot 消失，追加到「更多」末尾（footOrder 不动，移回时回原位）。 */
export function moveToMore(prefs: Partial<Prefs>, id: string): Partial<Prefs> {
  const next = (prefs.footMore || []).filter((x) => x !== id);
  next.push(id);
  return { footMore: next };
}

/** #328 从「更多」移回：条目回到 footOrder 里它原来的位置。 */
export function restoreFromMore(prefs: Partial<Prefs>, id: string): Partial<Prefs> {
  return { footMore: (prefs.footMore || []).filter((x) => x !== id) };
}

/**
 * 收起：进「更多」。选项卡里的条目**必须同时摘出 footTabs**——splitFoot 里选项卡
 * 优先于 more，只写 footMore 的话条目在界面上根本不会消失。
 */
export function hideToMore(prefs: Partial<Prefs>, id: string): Partial<Prefs> {
  return {
    footMore: [...(prefs.footMore || []).filter((x) => x !== id), id],
    footTabs: (prefs.footTabs || []).filter((x) => x !== id),
  };
}

/** 「更多」面板的置顶开关：收起 ⇄ 置顶（置顶回底部，不恢复成选项卡）。 */
export function togglePinned(prefs: Partial<Prefs>, id: string): Partial<Prefs> {
  return (prefs.footMore || []).includes(id) ? restoreFromMore(prefs, id) : hideToMore(prefs, id);
}

/** 编辑态拖拽排序：把 id 排到 targetId 之前/之后（其余相对序不变）。 */
export function reorderIds(
  ids: readonly string[],
  id: string,
  targetId: string,
  zone: 'before' | 'after'
): string[] {
  if (id === targetId) return [...ids];
  const others = ids.filter((x) => x !== id);
  const at = others.indexOf(targetId);
  if (at < 0) return [...ids];
  others.splice(zone === 'before' ? at : at + 1, 0, id);
  return others;
}

/** 当前路由是否命中该条目（插件页按 pluginId+pageId，内置页按 view）。 */
export function isFootActive(item: FootItem, route?: Partial<AppRoute>): boolean {
  if (item.pluginId) return route?.pluginId === item.pluginId && route?.pageId === item.page;
  if (item.hash) return route?.view === item.hash.replace('#/', '');
  return false;
}
