// plugin dev：清单解析、按需构建与 server 半侧加载。
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { NxkvPlugin } from '@nx-kv/plugin-sdk';
import { badInput } from '../../../core/errors.js';

export interface DevManifest {
  dir: string;
  pkg: Record<string, any>;
  api: string;
  server: string;
  client: string;
  style: string;
}

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

function quoteArg(value: string): string {
  return /[\s"]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
}

/** 把 nxkv 清单里的相对路径收进插件目录，拒绝 `..` 与绝对路径越界。 */
function inside(dir: string, value: unknown): string {
  const rel = String(value || '').trim();
  if (!rel) return '';
  const abs = resolve(dir, rel);
  const r = relative(dir, abs);
  if (!r || r.startsWith('..') || isAbsolute(r)) {
    throw badInput(`plugin dev：清单路径越出插件目录：${rel}`);
  }
  return abs;
}

export function readDevManifest(rawDir: string): DevManifest {
  const dir = resolve(rawDir);
  const pkgPath = join(dir, 'package.json');
  if (!existsSync(pkgPath)) throw badInput(`不是插件目录（缺少 package.json）：${dir}`);
  let pkg: Record<string, any>;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch (e) {
    throw badInput(`package.json 解析失败：${msgOf(e)}`);
  }
  const nxkv = pkg?.nxkv;
  if (!nxkv || typeof nxkv !== 'object') {
    throw badInput(`不是 nx-kv 插件包（package.json 缺少 nxkv 清单）：${dir}`);
  }
  const api = String(nxkv.api || '');
  if (!/^\^1(\.|$)/.test(api)) throw badInput(`插件 nxkv.api 不支持：${api || '（空）'}`);
  const server = inside(dir, nxkv.server);
  if (!server) throw badInput('插件 nxkv.server 未声明');
  return {
    dir,
    pkg,
    api,
    server,
    client: inside(dir, nxkv.client),
    style: inside(dir, nxkv.style),
  };
}

function runNpm(dir: string, args: string[], label: string): void {
  const cmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const line = [cmd, ...args].map(quoteArg).join(' ');
  const res = spawnSync(line, {
    cwd: dir,
    shell: process.platform === 'win32',
    stdio: 'inherit',
    timeout: 15 * 60 * 1000,
  });
  if (res.error) throw new Error(`${label}失败：${res.error.message}`);
  if (res.status !== 0) throw new Error(`${label}失败（exit ${res.status ?? '?'}）`);
}

/** 缺 server 产物时按插件自己的 build 脚本构建（与 plugin add 同口径）。 */
export function ensureBuilt(manifest: DevManifest, allowBuild: boolean): void {
  if (existsSync(manifest.server)) return;
  if (!allowBuild) {
    throw badInput(`插件产物不存在：${manifest.server}（去掉 --no-build，或先运行插件自己的 build）`);
  }
  if (!manifest.pkg?.scripts?.build) {
    throw badInput(`插件产物不存在且没有 build 脚本：${manifest.server}`);
  }
  if (!existsSync(join(manifest.dir, 'node_modules'))) {
    runNpm(manifest.dir, ['install', '--no-audit', '--no-fund'], '安装插件依赖');
  }
  runNpm(manifest.dir, ['run', 'build'], '构建插件');
  if (!existsSync(manifest.server)) {
    throw badInput(`插件构建后仍未生成 server 产物：${manifest.server}`);
  }
}

/** 动态加载 server 入口；query 用于绕过 ESM 缓存（热重载）。 */
export async function loadPluginServer(manifest: DevManifest): Promise<NxkvPlugin> {
  const url = `${pathToFileURL(manifest.server).href}?dev=${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const mod = (await import(url)) as { default?: NxkvPlugin } & NxkvPlugin;
  const plugin = (mod.default ?? mod) as NxkvPlugin;
  if (!plugin || typeof plugin !== 'object') {
    throw new Error('插件 server 入口没有导出插件对象（需要 export default definePlugin(...)）');
  }
  if (!plugin.id || !/^[a-z0-9][a-z0-9-]*$/.test(String(plugin.id))) {
    throw new Error(`插件 id 非法：${String(plugin.id)}`);
  }
  if (!/^\^1(\.|$)/.test(String(plugin.api || ''))) {
    throw new Error(`插件 api 不支持：${String(plugin.api)}`);
  }
  if (!plugin.name || !plugin.version) throw new Error('插件缺少 name / version');
  // 必填跟占用走（与 SDK definePlugin / runtime registry 同口径）：占 pretask 入口才成对必填；
  // 纯 gettask / candidates / rpc+页面 插件（skill-ref、perf）不写假实现。
  const hasPretask = typeof plugin.entries === 'function' || typeof plugin.buildDraft === 'function';
  if (hasPretask) {
    if (typeof plugin.entries !== 'function') throw new Error('占 pretask 入口的插件缺少 entries()');
    if (typeof plugin.buildDraft !== 'function') throw new Error('占 pretask 入口的插件缺少 buildDraft()');
  }
  if (plugin.rpc && typeof plugin.rpc !== 'object') throw new Error('插件 rpc 必须是对象');
  return plugin;
}
