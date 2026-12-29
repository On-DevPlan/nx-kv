// 插件 client bundle 加载器：注入共享 React/注册入口，按 /api/plugins 的启用清单
// 依次加载 /plugins/<id>/client.js。插件 bundle 自己调用 registerPlugin 完成自注册。
import { useEffect, useState } from 'react';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as jsxRuntime from 'react/jsx-runtime';
import { api } from '../api/client.js';
import { registerPluginUi, setEnabledPluginUi, setHiddenPluginHooks } from './registry.js';

/** 插件注册的一个 hook UI 点位（服务端枚举的 dock / toolbar；sidebar 由前端注册表补）。 */
export interface HostPluginHook {
  key: string;
  kind: 'sidebar' | 'dock' | 'toolbar' | 'pretask';
  label: string;
  scopes?: string[];
}

export interface HostPluginSummary {
  id: string;
  name: string;
  description: string;
  /** 插件图标 URL（插件包自带 SVG，如 /plugins/task-template/assets/icon.svg；空 = 用通用图标兜底） */
  icon: string;
  version: string;
  api: string;
  order: number;
  enabled: boolean;
  entryCount: number;
  /** 服务端声明的 hook 点位（dock / toolbar）。 */
  hooks?: HostPluginHook[];
  /** 已隐藏的 hook key 列表。 */
  hiddenHooks?: string[];
  clientUrl: string;
  styleUrl: string;
  error: string;
  /** 外部插件（plugin add / 环境变量登记）；false = 内置。 */
  external?: boolean;
  /** 发现来源标签（builtin / dir: / npm: / git: / env: / home:）。 */
  source?: string;
  /** 发现来源前缀（builtin / dir / npm / git / env / home）。 */
  sourceKind?: string;
  /** 更新通道：npm / git / unknown（来源不明，无法自动更新）。 */
  channel?: 'npm' | 'git' | 'unknown';
  /** npm 通道：包名与 npm 上的最新版本（未检查 = 空串）。 */
  npmPackage?: string;
  remoteVersion?: string;
  /** 本地版本 vs 远端：aligned / outdated / ahead / unknown。 */
  remoteState?: 'aligned' | 'outdated' | 'ahead' | 'unknown';
  /** git 通道：远端 URL / 当前分支 / 本机与远端的短 sha。 */
  gitUrl?: string;
  gitBranch?: string;
  localRev?: string;
  remoteRev?: string;
  /** unknown 通道：原因 + 下一步。 */
  originHint?: string;
  /** 面板可点的「更新」（npm 落后 / git 与远端不一致）/「卸载」（已登记）。 */
  canUpdate?: boolean;
  canRemove?: boolean;
  /** 面板可点的「绑定 git 来源」：来源不明且有可绑定的 git 地址。 */
  canBind?: boolean;
  /** 可绑定的 git 地址（package.json 声明的仓库 / 登记的 git 来源）。 */
  bindUrl?: string;
}

const loaded = new Set<string>();
let hostInstalled = false;

function installHost(): void {
  if (hostInstalled) return;
  hostInstalled = true;
  window.NxkvReact = React;
  window.NxkvReactDOM = ReactDOM;
  window.NxkvJsxRuntime = jsxRuntime;
  window.NxkvPluginHost = {
    api: '^1',
    registerPlugin: (id, def) => registerPluginUi(id, def),
  };
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      console.warn(`[plugin-ui] client.js 加载失败：${src}`);
      resolve();
    };
    document.head.appendChild(script);
  });
}

function ensureStyle(href: string): void {
  if (!href) return;
  if (document.querySelector(`link[data-nxkv-plugin-style="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.dataset.nxkvPluginStyle = href;
  document.head.appendChild(link);
}

export async function refreshPluginUi(): Promise<HostPluginSummary[]> {
  installHost();
  const list = await api<HostPluginSummary[]>('/api/plugins');
  const rows = Array.isArray(list) ? list : [];
  setEnabledPluginUi(rows.filter((p) => p.enabled && p.clientUrl).map((p) => p.id));
  setHiddenPluginHooks(
    Object.fromEntries(rows.map((p) => [p.id, p.hiddenHooks || []])),
  );
  for (const plugin of rows) {
    if (!plugin.enabled || !plugin.clientUrl) continue;
    ensureStyle(plugin.styleUrl);
    if (loaded.has(plugin.id)) continue;
    loaded.add(plugin.id);
    await loadScript(plugin.clientUrl);
  }
  return rows;
}

/** App 启动时加载一次；设置页开关后用 refreshPluginUi 增量加载。 */
export function usePluginUiLoader(): { plugins: HostPluginSummary[] | null; error: string } {
  const [plugins, setPlugins] = useState<HostPluginSummary[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    refreshPluginUi()
      .then((rows) => alive && setPlugins(rows))
      .catch((e) => alive && setError(String((e as Error).message || e)));
    return () => {
      alive = false;
    };
  }, []);
  return { plugins, error };
}
