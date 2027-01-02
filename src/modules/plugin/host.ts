// 插件宿主：加载包、激活（存储迁移 + legacy 导入）、入口汇总/可见性、草稿与 RPC 分派。
//
// 边界：宿主只认识 @nx-kv/plugin-sdk 的契约；插件的表结构/业务 SQL 全在插件包里。
import type {
  EntryView,
  NxkvPlugin,
  PluginContext,
  PluginTopicInfo,
  PretaskContext,
  PretaskDraft,
} from '@nx-kv/plugin-sdk';
import { badInput, notFound } from '../../core/errors.js';
import { db } from './repo/db.js';
import { allState, setState, stateOf } from './repo/state.js';
import { allHiddenHooks, HOOK_LOCAL_ID_RE, setHiddenHook } from './repo/hooks.js';
import {
  defaultOfScope,
  rowsOfScope,
  setDefault as setScopeDefault,
  setScope,
  type VisibilityRow,
} from './repo/visibility.js';
import { deleteLegacy, getLegacy, legacyKinds } from './repo/legacy.js';
import { setVersion, versionOf } from './repo/migrations.js';
import { loadPlugins, type LoadedPlugin } from './registry.js';
import { externalStatusOf, type RemoteState } from './npm.js';
import type { UpdateChannel } from './origin.js';
import { resolvePluginContext } from './context.js';

export interface PluginSummary {
  id: string;
  name: string;
  description: string;
  version: string;
  api: string;
  /** 插件图标 URL（插件包自带 SVG：/plugins/<id>/assets/icon.svg；空 = 没提供）。 */
  icon: string;
  order: number;
  enabled: boolean;
  entryCount: number;
  clientUrl: string;
  styleUrl: string;
  error: string;
  /** 该插件注册的 hook UI 点位（服务端可枚举的 dock / toolbar / pretask；sidebar 由前端注册表补）。 */
  hooks?: PluginHookSummary[];
  /** 被用户隐藏的 hook 点位 key（sidebar:<id> / dock:<localId> / toolbar:<localId> / pretask:<localId>）。 */
  hiddenHooks?: string[];
  /** 外部插件（plugin add / 环境变量登记）；设置页可标注来源。 */
  external?: boolean;
  /** 发现来源标签（builtin / dir: / npm: / git: / env: / home:）。 */
  source?: string;
  /** 更新通道：npm / git / unknown（来源不明，无法自动更新）。 */
  channel?: UpdateChannel;
  /** 登记的 npm 来源包名（npm 通道；其余为空串）。 */
  npmPackage?: string;
  /** npm 上的最新版本（未登记 / 未检查 = 空串）。 */
  remoteVersion?: string;
  /** 本地版本 vs 远端版本：aligned / outdated / ahead / unknown。 */
  remoteState?: RemoteState;
  /** git 通道：远端 URL / 当前分支 / 本机与远端的短 sha。 */
  gitUrl?: string;
  gitBranch?: string;
  localRev?: string;
  remoteRev?: string;
  /** unknown 通道：原因 + 下一步。 */
  originHint?: string;
  /** 发现来源前缀（builtin / dir / npm / git / env / home）。 */
  sourceKind?: string;
  /** 面板可点的「更新」/「卸载」。 */
  canUpdate?: boolean;
  canRemove?: boolean;
  /** 面板可点的「绑定 git 来源」：来源不明且有可绑定的 git 地址。 */
  canBind?: boolean;
  /** 可绑定的 git 地址（package.json 声明的仓库 / 登记的 git 来源）。 */
  bindUrl?: string;
}

/** 插件注册的一个 hook UI 点位（设置 → 插件里逐项开关）。 */
export interface PluginHookSummary {
  key: string;
  kind: 'sidebar' | 'dock' | 'toolbar' | 'pretask';
  label: string;
  /** toolbar 动作出现的工具区；其它 kind 为空。 */
  scopes?: string[];
}

/** 枚举 pretask 入口点位（新建页下拉 / 入口页）。空 ctx 之外补 repo / group 页性质，
 *  覆盖只在具体页面声明的入口（如 dir-annotate 的空定位返回 []）。 */
async function pretaskHooksOf(plugin: NxkvPlugin): Promise<PluginHookSummary[]> {
  if (typeof plugin.entries !== 'function') return [];
  const probeTopic = (kind: 'repo' | 'group'): PluginTopicInfo => ({
    key: '', name: '', kind, cwd: '', repoKey: '', groupKey: '',
  });
  const probes: PretaskContext[] = [{}, { topic: probeTopic('repo') }, { topic: probeTopic('group') }];
  const seen = new Map<string, PluginHookSummary>();
  for (const probe of probes) {
    try {
      const list = await plugin.entries(contextOf(plugin, probe));
      for (const entry of Array.isArray(list) ? list : []) {
        const id = String(entry?.id || '').trim();
        const prefix = `${plugin.id}:`;
        if (!id.startsWith(prefix)) continue;
        const localId = id.slice(prefix.length);
        if (!HOOK_LOCAL_ID_RE.test(localId)) continue;
        const key = `pretask:${localId}`;
        if (seen.has(key)) continue;
        seen.set(key, { key, kind: 'pretask', label: String(entry?.label || localId) });
      }
    } catch {
      /* fail-open：声明坏了不拦插件列表 */
    }
  }
  return [...seen.values()];
}

/** 枚举插件 server 侧声明的 hook 点位（pretask / dock / toolbar）；单个声明失败不影响列表。 */
async function hooksOf(plugin: NxkvPlugin): Promise<PluginHookSummary[]> {
  const hooks: PluginHookSummary[] = await pretaskHooksOf(plugin);
  const ctx = contextOf(plugin, {});
  if (typeof plugin.gettask === 'function') {
    try {
      const list = await plugin.gettask(ctx);
      for (const entry of Array.isArray(list) ? list : []) {
        const panel = entry?.ui?.panel;
        const localId = String(entry?.id || '').trim();
        if (!panel || !localId) continue;
        hooks.push({ key: `dock:${localId}`, kind: 'dock', label: String(entry.ui?.title || entry.label || localId) });
      }
    } catch {
      /* fail-open：声明坏了不拦插件列表 */
    }
  }
  if (typeof plugin.toolbar === 'function') {
    try {
      const list = await plugin.toolbar(ctx);
      for (const action of Array.isArray(list) ? list : []) {
        const localId = String(action?.id || '').trim();
        if (!localId) continue;
        hooks.push({
          key: `toolbar:${localId}`,
          kind: 'toolbar',
          label: String(action.label || localId),
          scopes: Array.isArray(action.scopes) ? action.scopes.map(String) : [],
        });
      }
    } catch {
      /* fail-open */
    }
  }
  return hooks;
}

export interface HostEntry extends EntryView {
  pluginName?: string;
  visible: boolean;
  /** 被 Hook UI 全局隐藏（pretask:<localId>）；与按 scope 的 visible 正交。 */
  hookHidden?: boolean;
  sortOrder: number;
}

export interface EntriesQuery extends PretaskContext {
  all?: boolean;
}

export interface EntriesResult {
  entries: HostEntry[];
  defaultEntryId: string;
  /** #286：defaultEntryId 是否来自本 scope 显式配置（false = 未配置 → 主按钮落空白任务页） */
  defaultExplicit: boolean;
  warnings: string[];
}

export interface DraftQuery extends PretaskContext {
  entryId: string;
  values?: Record<string, string>;
}

export interface VisibilityView {
  scopeKey: string;
  entries: VisibilityRow[];
  /** 本 scope 配的「新建页」默认入口；'' = 跟随插件声明。 */
  defaultEntryId: string;
}

const activated = new Set<string>();
const activationErrors = new Map<string, string>();
let activatedForDb = '';

/** 测试 / env 换库时清激活态：插件表属于具体 DB，不能跨库复用。 */
function ensureDbScope(): void {
  const path = db().path;
  if (path === activatedForDb) return;
  activatedForDb = path;
  activated.clear();
  activationErrors.clear();
}

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

function stateMap(): Map<string, boolean> {
  return new Map(allState().map((s) => [s.pluginId, s.enabled]));
}

function isEnabled(plugin: NxkvPlugin, states: Map<string, boolean>): boolean {
  return states.has(plugin.id) ? !!states.get(plugin.id) : !!plugin.defaultEnabled;
}

function contextOf(plugin: NxkvPlugin, ctx: PretaskContext): PluginContext {
  return {
    ...resolvePluginContext(ctx || {}),
    storage: db(),
    storageVersion: versionOf(plugin.id),
    log: (level, message) => {
      const line = `[plugin:${plugin.id}] ${level}: ${message}`;
      if (level === 'warn' || level === 'error') console.warn(line);
      else console.log(line);
    },
    legacy: {
      take: async (kind: string) => getLegacy(plugin.id, kind),
    },
  };
}

/** 激活一次：插件自己的表结构迁移 + 宿主暂存 legacy 数据导入。 */
async function ensureActivated(loaded: LoadedPlugin): Promise<string> {
  const plugin = loaded.plugin;
  if (!plugin) return loaded.error || '插件未加载';
  if (activated.has(plugin.id)) return activationErrors.get(plugin.id) || '';
  try {
    const conn = db();
    const from = versionOf(plugin.id);
    const migrated = plugin.migrateStorage?.(conn, from);
    const target = typeof migrated === 'number' ? migrated : Number(plugin.storageVersion) || from;
    if (target !== from) setVersion(plugin.id, target);

    for (const kind of legacyKinds(plugin.id)) {
      const payload = getLegacy(plugin.id, kind);
      if (payload === null) continue;
      if (!plugin.migrateLegacy) {
        contextOf(plugin, {}).log('warn', `有 legacy 数据 ${kind}，但插件未实现 migrateLegacy`);
        continue;
      }
      await plugin.migrateLegacy(contextOf(plugin, {}), kind, payload);
      deleteLegacy(plugin.id, kind);
    }
    activated.add(plugin.id);
    activationErrors.delete(plugin.id);
    return '';
  } catch (e) {
    const message = msgOf(e);
    activationErrors.set(plugin.id, message);
    return message;
  }
}

export function resetActivation(): void {
  activated.clear();
  activationErrors.clear();
}

/** 一个已启用且激活成功的插件 + 它看到的上下文（gettask 等生命周期点共用）。 */
export interface EnabledPluginHandle {
  plugin: NxkvPlugin;
  ctx: PluginContext;
}

/**
 * 列出「已启用 + 激活成功」的插件并逐个构造上下文。
 * 激活失败 / 未启用的插件只记 warning，不阻断调用方。
 */
export async function enabledPlugins(
  ctx: PretaskContext = {},
): Promise<{ handles: EnabledPluginHandle[]; warnings: string[] }> {
  ensureDbScope();
  const loaded = await loadPlugins();
  const states = stateMap();
  const warnings: string[] = [];
  const handles: EnabledPluginHandle[] = [];
  for (const l of loaded) {
    const plugin = l.plugin;
    if (!plugin || !isEnabled(plugin, states)) continue;
    const error = await ensureActivated(l);
    if (error) {
      warnings.push(`${plugin.id}: ${error}`);
      continue;
    }
    handles.push({ plugin, ctx: contextOf(plugin, ctx) });
  }
  return { handles, warnings };
}

/** 插件图标 URL：清单里的 nxkv.icon 是**包内**相对路径（assets/icon.svg），宿主只按 URL 发。 */
function pluginIconUrl(pluginId: string, info: LoadedPlugin['info']): string {
  const rel = String(info.manifest?.icon || '').trim();
  if (!pluginId || !rel) return '';
  return `/plugins/${encodeURIComponent(pluginId)}/${rel.replace(/^\/+/, '')}`;
}

/** 全局插件清单（设置页用）：包含加载失败与未启用的插件。 */
export async function listPlugins(): Promise<PluginSummary[]> {
  ensureDbScope();
  const loaded = await loadPlugins();
  const states = stateMap();
  const hiddenMap = allHiddenHooks();
  const out: PluginSummary[] = [];
  for (const l of loaded) {
    const plugin = l.plugin;
    if (!plugin) {
      out.push({
        id: l.info.packageName,
        name: l.info.manifest?.name || l.info.packageName,
        description: l.info.manifest?.description || '',
        version: l.info.pkgVersion,
        api: l.info.api,
        icon: '', // 加载失败时没有 plugin.id，静态路由也解析不到——不给死链
        order: l.info.manifest?.order ?? 1000,
        enabled: false,
        entryCount: 0,
        clientUrl: '',
        styleUrl: '',
        error: l.error,
        hooks: [],
        hiddenHooks: [],
        external: l.info.external,
        source: l.info.source,
        ...externalStatusOf(l.info, l.info.pkgVersion),
      });
      continue;
    }
    const enabled = isEnabled(plugin, states);
    let entryCount = 0;
    let error = '';
    if (enabled) {
      error = await ensureActivated(l);
      if (!error) {
        try {
          // 纯 gettask/candidates 插件可以没有 entries()。
          const list = typeof plugin.entries === 'function' ? await plugin.entries(contextOf(plugin, {})) : [];
          entryCount = Array.isArray(list) ? list.length : 0;
        } catch (e) {
          error = msgOf(e);
        }
      }
    }
    const hooks = enabled ? await hooksOf(plugin) : [];
    out.push({
      id: plugin.id,
      name: plugin.name,
      description: plugin.description || '',
      // 外部插件展示 package.json 的版本：它才是 npm 装 / 更新的那个版本，
      // 和下面的远端对齐判定同源（进程内缓存的旧模块声明的 version 会滞后）。
      version: l.info.external ? l.info.pkgVersion || plugin.version : plugin.version,
      api: plugin.api,
      icon: pluginIconUrl(plugin.id, l.info),
      order: Number(plugin.order) || 100,
      enabled,
      entryCount,
      clientUrl: l.info.client ? `/plugins/${encodeURIComponent(plugin.id)}/client.js` : '',
      styleUrl: l.info.style ? `/plugins/${encodeURIComponent(plugin.id)}/style.css` : '',
      error,
      hooks,
      hiddenHooks: hiddenMap[plugin.id] || [],
      external: l.info.external,
      source: l.info.source,
      // 版本对齐以 package.json 的版本为本地基线（插件自己声明的 version 可能滞后）。
      ...externalStatusOf(l.info, l.info.pkgVersion || plugin.version),
    });
  }
  out.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return out;
}

export async function setPluginEnabled(pluginId: string, enabled: boolean): Promise<PluginSummary[]> {
  ensureDbScope();
  const loaded = await loadPlugins();
  const hit = loaded.find((l) => l.plugin?.id === pluginId);
  if (!hit?.plugin) throw notFound(`没有插件 ${pluginId}`);
  setState(pluginId, !!enabled);
  if (enabled) {
    activated.delete(pluginId);
    activationErrors.delete(pluginId);
  }
  return listPlugins();
}

/** 逐个 hook UI 点位开关：只影响该点位的显示，不改变插件全局启用状态。 */
export async function setPluginHookVisible(
  pluginId: string,
  hook: string,
  visible: boolean,
): Promise<{ id: string; hook: string; visible: boolean; hiddenHooks: string[] }> {
  ensureDbScope();
  const loaded = await loadPlugins();
  const hit = loaded.find((l) => l.plugin?.id === pluginId);
  if (!hit?.plugin) throw notFound(`没有插件 ${pluginId}`);
  const hiddenHooks = setHiddenHook(pluginId, hook, visible);
  return { id: pluginId, hook, visible, hiddenHooks };
}

export function scopeKeyOf(ctx: PretaskContext): string {
  if (ctx.topicKey) return `topic:${ctx.topicKey}`;
  if (ctx.repoKey) return `repo:${ctx.repoKey}`;
  if (ctx.groupKey) return `group:${ctx.groupKey}`;
  return '';
}

export function isScopeKey(value: string): boolean {
  return /^(topic|repo|group):.+/.test(String(value || ''));
}

/** 入口列表：只返回已启用插件；all=false 时按当前 scope 过滤隐藏项。 */
export async function listEntries(query: EntriesQuery = {}): Promise<EntriesResult> {
  ensureDbScope();
  const loaded = await loadPlugins();
  const states = stateMap();
  const { all = false, ...ctx } = query;
  const scopeKey = scopeKeyOf(ctx);
  const vis = new Map(rowsOfScope(scopeKey).map((r) => [r.entryId, r]));
  const hiddenMap = allHiddenHooks();
  const pluginOrder = new Map(loaded.filter((l) => l.plugin).map((l) => [l.plugin!.id, Number(l.plugin!.order) || 100]));
  const warnings: string[] = [];
  const collected: HostEntry[] = [];

  for (const l of loaded) {
    const plugin = l.plugin;
    if (!plugin || !isEnabled(plugin, states)) continue;
    const error = await ensureActivated(l);
    if (error) {
      warnings.push(`${plugin.id}: ${error}`);
      continue;
    }
    // 没有 entries() 的插件在 pretask 槽位上没有入口。
    if (typeof plugin.entries !== 'function') continue;
    let list: EntryView[] = [];
    try {
      list = await plugin.entries(contextOf(plugin, ctx));
    } catch (e) {
      warnings.push(`${plugin.id}: ${msgOf(e)}`);
      continue;
    }
    const hiddenSet = new Set(hiddenMap[plugin.id] || []);
    for (const entry of Array.isArray(list) ? list : []) {
      if (!entry || typeof entry !== 'object') continue;
      if (!entry.id || !String(entry.id).startsWith(`${plugin.id}:`)) {
        warnings.push(`${plugin.id}: 入口 id 非法（应为 ${plugin.id}:...）：${String(entry.id)}`);
        continue;
      }
      if (entry.kind !== 'draft' && entry.kind !== 'panel') {
        warnings.push(`${plugin.id}: 入口 ${entry.id} 的 kind 非法`);
        continue;
      }
      const hookHidden = hiddenSet.has(`pretask:${String(entry.id).slice(plugin.id.length + 1)}`);
      const row = vis.get(entry.id);
      const visible = row ? row.visible : true;
      if (!all && (!visible || hookHidden)) continue;
      collected.push({
        ...entry,
        pluginId: plugin.id,
        pluginName: plugin.name,
        visible,
        ...(hookHidden ? { hookHidden: true } : {}),
        sortOrder: row ? row.sortOrder : Number(entry.order) || 0,
      });
    }
  }

  collected.sort(
    (a, b) =>
      a.sortOrder - b.sortOrder ||
      (pluginOrder.get(a.pluginId) || 100) - (pluginOrder.get(b.pluginId) || 100) ||
      (Number(a.order) || 0) - (Number(b.order) || 0) ||
      a.id.localeCompare(b.id),
  );
  const visibleList = collected.filter((e) => e.visible && !e.hookHidden);
  // 默认入口（#286）：只有本 scope **显式配置**才算默认，不回落插件声明 / 首个草稿 /
  // 首个可见入口；未配置 = 「＋ 新建页」直接创建空白任务页。配置项被隐藏时视同未配置。
  const scopeDefault = defaultOfScope(scopeKey);
  const explicit = scopeDefault ? visibleList.find((e) => e.id === scopeDefault) : undefined;
  return {
    entries: collected,
    defaultEntryId: explicit ? explicit.id : '',
    defaultExplicit: !!explicit,
    warnings,
  };
}

function visibilityView(scopeKey: string): VisibilityView {
  return { scopeKey, entries: rowsOfScope(scopeKey), defaultEntryId: defaultOfScope(scopeKey) };
}

export async function getVisibility(scopeKey: string): Promise<VisibilityView> {
  ensureDbScope();
  if (!isScopeKey(scopeKey)) throw badInput(`非法 scopeKey：${scopeKey}（应为 topic:/repo:/group:）`);
  return visibilityView(scopeKey);
}

/** 设某个 scope 的「新建页」默认入口；entryId 为空 = 不指定（主按钮落空白任务页）。 */
export async function setDefaultEntry(scopeKey: string, entryId: string): Promise<VisibilityView> {
  ensureDbScope();
  if (!isScopeKey(scopeKey)) throw badInput(`非法 scopeKey：${scopeKey}（应为 topic:/repo:/group:）`);
  const id = String(entryId || '').trim();
  if (id && !id.includes(':')) throw badInput(`非法入口 id：${id}（应形如 task-template:ref）`);
  setScopeDefault(scopeKey, id);
  return visibilityView(scopeKey);
}

export async function setVisibility(
  scopeKey: string,
  entries: readonly { entryId: string; visible: boolean; sortOrder?: number }[],
): Promise<VisibilityView> {
  ensureDbScope();
  if (!isScopeKey(scopeKey)) throw badInput(`非法 scopeKey：${scopeKey}（应为 topic:/repo:/group:）`);
  for (const e of entries) {
    if (!e || typeof e.entryId !== 'string' || !e.entryId.includes(':')) {
      throw badInput(`非法入口 id：${String(e && e.entryId)}`);
    }
  }
  setScope(scopeKey, entries);
  return visibilityView(scopeKey);
}

/** 生成 pretask 草稿。入口必须属于已启用插件且在当前 scope 可见。 */
export async function buildDraft(query: DraftQuery): Promise<PretaskDraft> {
  ensureDbScope();
  const entryId = String(query.entryId || '').trim();
  if (!entryId.includes(':')) throw badInput('需要 entryId（形如 task-template:ref）');
  const pluginId = entryId.slice(0, entryId.indexOf(':'));
  const loaded = await loadPlugins();
  const hit = loaded.find((l) => l.plugin?.id === pluginId);
  if (!hit?.plugin) throw notFound(`没有插件 ${pluginId}`);
  const states = stateMap();
  if (!isEnabled(hit.plugin, states)) throw badInput(`插件 ${pluginId} 已禁用`);
  const error = await ensureActivated(hit);
  if (error) throw new Error(`插件 ${pluginId} 激活失败：${error}`);

  const { entryId: _e, values, ...ctx } = query;
  // 纯 gettask/candidates 型插件不提供 buildDraft。
  if (typeof hit.plugin.buildDraft !== 'function') {
    throw badInput(`插件 ${pluginId} 不提供草稿生成（buildDraft），不能生成 pretask 草稿`);
  }
  const list = typeof hit.plugin.entries === 'function' ? await hit.plugin.entries(contextOf(hit.plugin, ctx)) : [];
  const entry = (Array.isArray(list) ? list : []).find((e) => e.id === entryId);
  if (!entry) throw notFound(`入口不存在或当前主题不可见：${entryId}`);
  if (entry.kind === 'panel') throw badInput(`入口 ${entryId} 是面板入口，不能生成草稿`);

  // 任务正文完全由插件生成：宿主只把「入口 + 槽位值」交给 buildDraft，
  // 不渲染任何模板（槽位 / 预览 / 正文格式都是插件自己的实现）。
  const draft = await hit.plugin.buildDraft(contextOf(hit.plugin, ctx), entryId, values || {});
  const body = String((draft && draft.body) || '');
  if (!body.trim()) throw new Error('插件返回了空草稿');
  return { body, ...(draft && draft.title ? { title: String(draft.title) } : {}) };
}

/** 插件自有 RPC（插件管理页面/目录批注页用）。ctx 由宿主页面透传，宿主负责补全。 */
export async function callRpc(
  pluginId: string,
  method: string,
  params?: unknown,
  ctx: PretaskContext = {},
): Promise<unknown> {
  ensureDbScope();
  if (!/^[A-Za-z][\w]*$/.test(String(method || ''))) throw badInput(`非法 RPC 方法：${String(method)}`);
  const loaded = await loadPlugins();
  const hit = loaded.find((l) => l.plugin?.id === pluginId);
  if (!hit?.plugin) throw notFound(`没有插件 ${pluginId}`);
  const states = stateMap();
  if (!isEnabled(hit.plugin, states)) throw badInput(`插件 ${pluginId} 已禁用`);
  const error = await ensureActivated(hit);
  if (error) throw new Error(`插件 ${pluginId} 激活失败：${error}`);
  const fn = hit.plugin.rpc?.[method];
  if (typeof fn !== 'function') throw notFound(`插件 ${pluginId} 没有 RPC 方法 ${method}`);
  return fn(contextOf(hit.plugin, ctx), params);
}

/** 当前插件是否启用（其他宿主模块可查）。 */
export async function pluginEnabled(pluginId: string): Promise<boolean> {
  const loaded = await loadPlugins();
  const plugin = loaded.find((l) => l.plugin?.id === pluginId)?.plugin;
  if (!plugin) return false;
  return stateOf(pluginId) ?? !!plugin.defaultEnabled;
}

/** hook 分发用：启用且激活成功的插件 + 已建好的上下文（顺序由调用方按 order 排） */
export async function activePluginsForHook(ctx: PretaskContext = {}): Promise<Array<{ plugin: NxkvPlugin; ctx: PluginContext }>> {
  ensureDbScope();
  const loaded = await loadPlugins();
  const states = stateMap();
  const out: Array<{ plugin: NxkvPlugin; ctx: PluginContext }> = [];
  for (const l of loaded) {
    if (!l.plugin || !isEnabled(l.plugin, states) || (await ensureActivated(l))) continue;
    out.push({ plugin: l.plugin, ctx: contextOf(l.plugin, ctx) });
  }
  return out;
}

export { loadPlugins } from './registry.js';
export type { LoadedPlugin } from './registry.js';
