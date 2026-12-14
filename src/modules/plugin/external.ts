// 外部插件：注册表（settings 表 `app.externalPlugins`）+ 目录发现。
//
// 外部插件不随 nx-kv 包分发：登记后，宿主启动 / 请求插件列表时按登记目录加载（server）
// 并从该目录提供 client 资产。
//
// 发现来源（全部只读）：settings 注册表、NX_KV_PLUGIN_DIRS（开发调试）、$NX_KV_HOME/plugins
// （npm 安装根 / git repos/ / 直接放置的包目录）。只认 package.json 里带 nxkv.api +
// nxkv.server 的包；目录按 realpath 去重，内置插件优先（registry 合并时仲裁）。
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { APP_DIR } from '../../core/paths.js';
import { readSettingRaw, writeSettingRaw } from '../../core/db/settings.js';
import { db } from './repo/db.js';

/** settings 表里的注册表键（数组，元素见 ExternalPluginRecord）。 */
export const EXTERNAL_PLUGINS_KEY = 'app.externalPlugins';

/** 登记的 npm 来源（plugin check 写入）：包名 + 最近一次查到的远端版本。 */
export interface NpmOrigin {
  package: string;
  version: string;
  /** 检查时间（ISO）。 */
  checkedAt: string;
}

/** 一条外部插件登记（plugin add 写入）。 */
export interface ExternalPluginRecord {
  /** npm 包名（展示 / 去重；目录来源取 package.json 的 name）。 */
  package: string;
  /** 插件包绝对目录（含 package.json 与 dist 产物）。 */
  dir: string;
  /** 来源：dir:/npm:/git: 前缀 + 原始值。 */
  source: string;
  /** 登记时间（ISO）。 */
  addedAt: string;
  /** npm 来源（plugin check 探测后登记；没在 npm 上 / 未检查时缺省）。 */
  npm?: NpmOrigin;
}

/** 发现结果：交给 registry 读取 package.json 的一行。 */
export interface ExternalPluginRef {
  name: string;
  dir: string;
  source: string;
}

/** 外部插件安装根（$NX_KV_HOME/plugins）。 */
export function externalRoot(): string {
  return join(APP_DIR, 'plugins');
}

function errMsg(e: unknown): string {
  return String((e as Error)?.message || e);
}

/** 读注册表（脏数据按空数组处理；只保留形状完整的行）。 */
export function readExternalRecords(): ExternalPluginRecord[] {
  let raw: unknown;
  try {
    raw = readSettingRaw(db(), EXTERNAL_PLUGINS_KEY);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: ExternalPluginRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const dir = String(row.dir || '').trim();
    if (!dir) continue;
    const npmRaw = row.npm as Record<string, unknown> | undefined;
    const npmPkg = String(npmRaw?.package || '').trim();
    const npmVer = String(npmRaw?.version || '').trim();
    out.push({
      package: String(row.package || ''),
      dir,
      source: String(row.source || ''),
      addedAt: String(row.addedAt || ''),
      ...(npmPkg && npmVer
        ? { npm: { package: npmPkg, version: npmVer, checkedAt: String(npmRaw?.checkedAt || '') } }
        : {}),
    });
  }
  return out;
}

/** 覆盖写注册表（plugin add / remove 用）。 */
export function writeExternalRecords(rows: ExternalPluginRecord[]): void {
  writeSettingRaw(db(), EXTERNAL_PLUGINS_KEY, rows);
}

/** 读一个插件目录的 package.json；不是带 nxkv 清单的包则返回 null。 */
export function readPluginManifest(dir: string): { name: string; nxkv: Record<string, any> } | null {
  const pkgPath = join(dir, 'package.json');
  if (!existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, any>;
    const nxkv = pkg?.nxkv;
    if (!nxkv || !nxkv.api || !nxkv.server) return null;
    return { name: String(pkg.name || ''), nxkv };
  } catch {
    return null;
  }
}

/**
 * NX_KV_PLUGIN_DIRS 解析：每项既可以是插件包目录，也可以是包含多个插件目录的父目录。
 * 返回的是「候选插件目录」（尚未校验 manifest）。
 */
function envPluginDirs(): Array<{ dir: string; source: string }> {
  const raw = String(process.env.NX_KV_PLUGIN_DIRS || '').trim();
  if (!raw) return [];
  const out: Array<{ dir: string; source: string }> = [];
  const parts = raw.split(/\r?\n|;/).map((x) => x.trim()).filter(Boolean);
  for (const part of parts) {
    const dir = resolve(part);
    out.push({ dir, source: `env:${part}` });
  }
  return out;
}

/** 扫一个目录下可能存在的插件包（直接子目录 / node_modules / repos）。 */
function scanPluginRoot(root: string, source: string): Array<{ dir: string; source: string }> {
  if (!existsSync(root)) return [];
  const out: Array<{ dir: string; source: string }> = [];
  const push = (dir: string, label: string) => {
    out.push({ dir, source: `${label}:${dir}` });
  };
  const listDirs = (base: string): string[] => {
    try {
      return readdirSync(base, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => join(base, e.name));
    } catch {
      return [];
    }
  };

  // 直接放在插件根下的包目录
  for (const dir of listDirs(root)) {
    if (readPluginManifest(dir)) push(dir, source);
  }
  // npm install --prefix 的产物
  const nm = join(root, 'node_modules');
  try {
    for (const entry of readdirSync(nm, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = join(nm, entry.name);
      if (entry.name.startsWith('@')) {
        for (const scoped of listDirs(full)) if (readPluginManifest(scoped)) push(scoped, source);
      } else if (readPluginManifest(full)) {
        push(full, source);
      }
    }
  } catch {
    /* 没有 node_modules：正常 */
  }
  // git clone 的 repos/<name>
  const repos = join(root, 'repos');
  for (const dir of listDirs(repos)) {
    if (readPluginManifest(dir)) push(dir, source);
  }
  return out;
}

/** 合并所有外部插件候选目录（注册表优先，随后 env，最后安装根扫描）。 */
export function discoverExternalRefs(): ExternalPluginRef[] {
  const seen = new Set<string>();
  const out: ExternalPluginRef[] = [];
  const add = (dirRaw: string, source: string, strict: boolean) => {
    const dir = resolve(dirRaw);
    if (!existsSync(dir)) {
      if (strict) out.push({ name: '', dir, source });
      return;
    }
    let real = dir;
    try { real = realpathSync(dir); } catch { /* 用原路径 */ }
    if (seen.has(real)) return;
    const manifest = readPluginManifest(real);
    if (!manifest) {
      // 显式登记（注册表 / env 单包）的坏包要暴露错误；扫描出来的非插件目录直接跳过。
      if (strict) {
        seen.add(real);
        out.push({ name: '', dir: real, source });
      }
      return;
    }
    seen.add(real);
    out.push({ name: manifest.name, dir: real, source });
  };

  for (const rec of readExternalRecords()) add(rec.dir, rec.source || `dir:${rec.dir}`, true);
  for (const item of envPluginDirs()) {
    if (readPluginManifest(item.dir)) {
      add(item.dir, item.source, true);
      continue;
    }
    // 父目录：扫它的直接子目录
    for (const child of scanPluginRoot(item.dir, item.source)) add(child.dir, child.source, true);
  }
  for (const child of scanPluginRoot(externalRoot(), 'home')) add(child.dir, child.source, false);
  return out;
}

/** 给 plugin add 用：把一条登记写入注册表（按 dir / package 去重 upsert）。 */
export function upsertExternalRecord(rec: ExternalPluginRecord): ExternalPluginRecord[] {
  const rows = readExternalRecords();
  const same = (r: ExternalPluginRecord) =>
    (rec.dir && resolve(r.dir) === resolve(rec.dir)) ||
    (rec.package && r.package === rec.package);
  const next = rows.filter((r) => !same(r));
  next.push(rec);
  next.sort((a, b) => a.package.localeCompare(b.package) || a.dir.localeCompare(b.dir));
  writeExternalRecords(next);
  return next;
}

/** 给 plugin remove 用：移除登记（按 package / dir / 插件 id 由调用方解析后传入）。 */
export function removeExternalRecord(match: { package?: string; dir?: string }): ExternalPluginRecord[] {
  const rows = readExternalRecords();
  const next = rows.filter((r) => {
    if (match.dir && resolve(r.dir) === resolve(match.dir)) return false;
    if (match.package && r.package === match.package) return false;
    return true;
  });
  writeExternalRecords(next);
  return next;
}

/** 目录是否在外部插件安装根内（plugin remove --purge 的安全边界）。 */
export function isUnderExternalRoot(dir: string): boolean {
  const root = externalRoot();
  const rel = relative(root, resolve(dir));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** 统一错误文案（action 层直接透出）。 */
export function externalError(e: unknown): string {
  return errMsg(e);
}

/** 绝对路径归一（供 action 展示 / 校验）。 */
export function normalizeDir(raw: string): string {
  return isAbsolute(raw) ? resolve(raw) : resolve(process.cwd(), raw);
}
