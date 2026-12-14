// 插件包发现与 server 半侧加载。
//
// 内置插件：packages/*/package.json 的 nxkv 字段是唯一清单；gen-plugins 只生成
// `{ name, dir }`，宿主按**包根相对目录**解析 package.json 与 dist 产物，
// 不依赖 node_modules 里的包链接——发布包携带 packages/，npx nx-kv 也能加载。
//
// v1 同进程加载（内部可信插件）；包只依赖 @nx-kv/plugin-sdk 构建期类型与 React。
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { NxkvPlugin } from '@nx-kv/plugin-sdk';
import { PLUGIN_PACKAGES, type PluginPackageRef } from './plugins.generated.js';
import { discoverExternalRefs } from './external.js';

/** 包根（src/modules/plugin/ 往上三层；dev 与发布包同一布局）。 */
const PKG_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

export interface PluginPackageInfo {
  packageName: string;
  dir: string;
  api: string;
  server: string;
  client: string;
  style: string;
  /** package.json 的 version（版本对齐以它为本地版本基线；插件未加载成功时也可用）。 */
  pkgVersion: string;
  /** 是否来自外部登记（plugin add / NX_KV_PLUGIN_DIRS / $NX_KV_HOME/plugins）。 */
  external: boolean;
  /** 来源标签（builtin / dir: / npm: / git: / env: / home:）。 */
  source: string;
  /** 清单名片（可选）：插件身份冗余存 nxkv 字段，产物加载失败时设置页仍能显示「它是谁」。 */
  manifest?: PluginManifestIdentity;
}

/** nxkv 清单里的可选身份字段（与 server 入口 definePlugin 重复声明时，以载入成功者为准）。 */
export interface PluginManifestIdentity {
  name?: string;
  description?: string;
  icon?: string;
  order?: number;
  defaultEnabled?: boolean;
}

export interface LoadedPlugin {
  info: PluginPackageInfo;
  plugin: NxkvPlugin | null;
  error: string;
}

/** 合并内置清单与外部发现结果（外部排在后面，id 冲突时内置优先）。 */
function allRefs(): Array<PluginPackageRef & { external: boolean; source: string }> {
  const builtin = PLUGIN_PACKAGES.map((ref) => ({ ...ref, external: false, source: 'builtin' }));
  let external: Array<{ name: string; dir: string; source: string }> = [];
  try {
    external = discoverExternalRefs();
  } catch {
    external = [];
  }
  return [
    ...builtin,
    ...external.map((ref) => ({ name: ref.name, dir: ref.dir, external: true, source: ref.source })),
  ];
}

function readPackageInfo(ref: PluginPackageRef & { external: boolean; source: string }): PluginPackageInfo | null {
  const dir = isAbsolute(ref.dir) ? ref.dir : resolve(PKG_ROOT, ref.dir);
  const pkgPath = resolve(dir, 'package.json');
  if (!existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, any>;
    const nxkv = pkg?.nxkv;
    if (!nxkv || !nxkv.api || !nxkv.server) return null;
    return {
      packageName: ref.name || String(pkg.name || ''),
      dir,
      api: String(nxkv.api),
      server: resolve(dir, String(nxkv.server)),
      client: nxkv.client ? resolve(dir, String(nxkv.client)) : '',
      style: nxkv.style ? resolve(dir, String(nxkv.style)) : '',
      pkgVersion: String(pkg.version || ''),
      external: !!ref.external,
      source: ref.source || '',
      manifest: {
        ...(nxkv.name ? { name: String(nxkv.name) } : {}),
        ...(nxkv.description ? { description: String(nxkv.description) } : {}),
        ...(nxkv.icon ? { icon: String(nxkv.icon) } : {}),
        ...(Number.isFinite(Number(nxkv.order)) && nxkv.order !== undefined && nxkv.order !== null ? { order: Number(nxkv.order) } : {}),
        ...(typeof nxkv.defaultEnabled === 'boolean' ? { defaultEnabled: nxkv.defaultEnabled } : {}),
      },
    };
  } catch {
    return null;
  }
}

let cache: Promise<LoadedPlugin[]> | null = null;

/** 清缓存（测试 / 开发时重建插件包后用）。 */
export function resetPluginCache(): void {
  cache = null;
}

/** 单个插件包的加载（读清单 + import + 校验；不判重——去重由 doLoad 按登记顺序仲裁）。 */
async function loadOne(ref: PluginPackageRef & { external: boolean; source: string }): Promise<
  { info: PluginPackageInfo; plugin: NxkvPlugin | null; error: string }
> {
  const info = readPackageInfo(ref);
  if (!info) {
    return {
      info: {
        packageName: ref.name,
        dir: isAbsolute(ref.dir) ? ref.dir : resolve(PKG_ROOT, ref.dir),
        api: '',
        server: '',
        client: '',
        style: '',
        pkgVersion: '',
        external: !!ref.external,
        source: ref.source || '',
      },
      plugin: null,
      error: `插件包 ${ref.name || ref.dir} 的 package.json 缺失或没有可用的 nxkv 清单（目录 ${ref.dir}）`,
    };
  }
  if (!existsSync(info.server)) {
    return { info, plugin: null, error: `插件 server 产物不存在：${info.server}（先构建插件，或检查 nxkv.server）` };
  }
  try {
    const mod = (await import(pathToFileURL(info.server).href)) as Record<string, any>;
    const plugin = (mod.default || mod.plugin) as NxkvPlugin | undefined;
    if (!plugin || typeof plugin !== 'object') throw new Error('server 入口没有默认导出插件对象');
    if (!plugin.api || !/^\^1(\.|$)/.test(String(plugin.api))) throw new Error(`不支持的插件 API：${String(plugin.api)}`);
    if (!plugin.id || /[:.]/.test(String(plugin.id))) throw new Error(`非法插件 id：${String(plugin.id)}`);
    // 必填跟占用走（与 SDK definePlugin 同口径）：占 pretask 入口才要求 entries/buildDraft。
    const hasPretask = typeof plugin.entries === 'function' || typeof plugin.buildDraft === 'function';
    if (hasPretask) {
      if (typeof plugin.entries !== 'function') throw new Error('占 pretask 入口的插件缺少 entries()');
      if (typeof plugin.buildDraft !== 'function') throw new Error('占 pretask 入口的插件缺少 buildDraft()');
    }
    return { info, plugin, error: '' };
  } catch (e) {
    return { info, plugin: null, error: String((e as Error).message || e) };
  }
}

/**
 * 加载全部插件：import 阶段并行（各包互相独立、入口只构造纯对象），
 * 去重与输出顺序按登记顺序串行仲裁（内置在前、外部按登记顺序）。
 */
async function doLoad(): Promise<LoadedPlugin[]> {
  const refs = allRefs();
  const loaded = await Promise.all(refs.map(loadOne));
  const out: LoadedPlugin[] = [];
  const seenIds = new Set<string>();
  for (const hit of loaded) {
    if (!hit.plugin) {
      out.push({ info: hit.info, plugin: null, error: hit.error });
      continue;
    }
    if (seenIds.has(hit.plugin.id)) {
      out.push({
        info: hit.info,
        plugin: null,
        error: `插件 id「${hit.plugin.id}」已被内置或其他插件占用（外部插件按登记顺序跳过）`,
      });
      continue;
    }
    seenIds.add(hit.plugin.id);
    out.push({ info: hit.info, plugin: hit.plugin, error: '' });
  }
  return out;
}

/** 加载全部插件（并发安全；只有一次实际 import）。 */
export function loadPlugins(): Promise<LoadedPlugin[]> {
  if (!cache) cache = doLoad();
  return cache;
}

/** 资产路由用的包信息查找（只认成功加载的插件）。 */
export async function packageInfoOf(pluginId: string): Promise<PluginPackageInfo | null> {
  const loaded = await loadPlugins();
  return loaded.find((l) => l.plugin?.id === pluginId)?.info || null;
}
