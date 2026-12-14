// 外部插件的 npm 来源：查远端最新版本、登记 npm 来源、版本对齐判定。
//
// 「登记 npm 来源」= 往 settings 注册表的对应行写 npm 字段（包名 + 最近一次查到的远端版本）；
// 没登记过的外部插件（env / home 发现）只进内存缓存，不落盘。
//
// 探测走本机 `npm view`（遵循用户 .npmrc 的 registry，不硬编码 registry.npmjs.org）。
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { compareVersions } from '../../shared/plugin-version.js';
import {
  readExternalRecords,
  writeExternalRecords,
  type ExternalPluginRecord,
  type NpmOrigin,
} from './external.js';
import { loadPlugins, type PluginPackageInfo } from './registry.js';

export interface NpmProbe {
  package: string;
  /** npm 上的最新版本；查不到为空串。 */
  version: string;
  /** 失败原因（包不存在 / 网络 / npm 不可用）；成功为空串。 */
  error: string;
  /** 包在 registry 上不存在（与网络失败区分：404 才注销已登记的 npm 来源）。 */
  notFound: boolean;
}

export type NpmProbeFn = (pkg: string) => Promise<NpmProbe>;

const PROBE_TTL_MS = 5 * 60 * 1000;
const PROBE_TIMEOUT_MS = 60 * 1000;
const PKG_NAME_RE = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i;

const cache = new Map<string, { at: number; hit: NpmProbe }>();
let probeOverride: NpmProbeFn | null = null;

/** 测试注入：替换探测实现（单测不触网）。传 null 还原。 */
export function setNpmProbeForTest(fn: NpmProbeFn | null): void {
  probeOverride = fn;
}

export function clearNpmCache(): void {
  cache.clear();
}

function tail(text: string, lines = 4): string {
  return String(text || '').trim().split(/\r?\n/).slice(-lines).join(' ').slice(0, 300);
}

/** `npm view <pkg> version --json` 的输出：正常是 JSON 字符串，dist-tag 多版本时是数组。 */
function parseViewVersion(stdout: string): string {
  const text = String(stdout || '').trim();
  if (!text) return '';
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'string') return parsed.trim();
    if (Array.isArray(parsed) && parsed.length) return String(parsed[parsed.length - 1]).trim();
  } catch {
    /* 非 JSON：按纯文本兜底 */
  }
  return text.split(/\r?\n/).pop()?.trim() || '';
}

function runNpmView(pkg: string): Promise<NpmProbe> {
  return new Promise((done) => {
    const bin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const child = spawn(bin, ['view', pkg, 'version', '--json'], {
      shell: process.platform === 'win32',
      windowsHide: true,
      env: { ...process.env, npm_config_loglevel: 'error' },
    });
    let out = '';
    let err = '';
    let settled = false;
    const finish = (hit: NpmProbe) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done(hit);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ package: pkg, version: '', error: `npm 查询超时（${PROBE_TIMEOUT_MS / 1000}s）`, notFound: false });
    }, PROBE_TIMEOUT_MS);
    child.stdout?.on('data', (d) => { out += String(d); });
    child.stderr?.on('data', (d) => { err += String(d); });
    child.on('error', (e) => {
      finish({ package: pkg, version: '', error: `npm 不可用：${e.message}`, notFound: false });
    });
    child.on('close', (code) => {
      if (code === 0) {
        const version = parseViewVersion(out);
        finish(
          version
            ? { package: pkg, version, error: '', notFound: false }
            : { package: pkg, version: '', error: 'npm 没有返回版本号', notFound: false },
        );
        return;
      }
      const notFound = /E404|404 Not Found|is not in this registry/i.test(err);
      finish({
        package: pkg,
        version: '',
        error: notFound ? `npm 上没有包「${pkg}」` : tail(err) || `npm view 退出码 ${code ?? '?'}`,
        notFound,
      });
    });
  });
}

/** 查一个包在 npm 上的最新版本（默认吃 5 分钟缓存；force=true 强制重查）。 */
export async function probeNpm(pkg: string, opts: { force?: boolean } = {}): Promise<NpmProbe> {
  const name = String(pkg || '').trim();
  if (!PKG_NAME_RE.test(name)) {
    return { package: name, version: '', error: `不是合法的 npm 包名：${name || '(空)'}`, notFound: false };
  }
  const cached = cache.get(name);
  if (!opts.force && cached && Date.now() - cached.at < PROBE_TTL_MS) return cached.hit;
  const hit = probeOverride ? await probeOverride(name) : await runNpmView(name);
  cache.set(name, { at: Date.now(), hit });
  return hit;
}

/** 来源前缀（builtin / dir / npm / git / env / home）。 */
export function sourceKindOf(source: string): string {
  return String(source || '').split(':')[0] || '';
}

export type RemoteState = 'aligned' | 'outdated' | 'ahead' | 'unknown';

/** 本地版本与远端版本的对齐状态；任一侧未知 = unknown。 */
export function remoteStateOf(local: string, remote: string): RemoteState {
  if (!String(local || '').trim() || !String(remote || '').trim()) return 'unknown';
  const cmp = compareVersions(local, remote);
  return cmp === 0 ? 'aligned' : cmp < 0 ? 'outdated' : 'ahead';
}

function recordOf(info: PluginPackageInfo): ExternalPluginRecord | undefined {
  if (!info.external) return undefined;
  const dir = resolve(info.dir);
  return readExternalRecords().find((r) => resolve(r.dir) === dir);
}

/** 设置页 / plugin list 用的外部插件状态（纯读，不触网）。 */
export interface ExternalStatus {
  /** 登记的 npm 来源包名（未登记 = 空串）。 */
  npmPackage: string;
  /** npm 上的最新版本（未登记 / 未检查 = 空串）。 */
  remoteVersion: string;
  /** 本地版本与远端版本是否对齐：aligned / outdated / ahead / unknown。 */
  remoteState: RemoteState;
  /** 来源前缀（builtin / dir / npm / git / env / home）。 */
  sourceKind: string;
  /** 面板可点的「更新」：npm 安装且本地落后于远端。 */
  canUpdate: boolean;
  /** 面板可点的「卸载」：在注册表里有登记。 */
  canRemove: boolean;
}

export function externalStatusOf(info: PluginPackageInfo, localVersion: string): ExternalStatus {
  const rec = recordOf(info);
  const kind = sourceKindOf(info.source);
  const pkg = rec?.npm?.package || '';
  const cached = !pkg && info.external ? cache.get(info.packageName)?.hit : undefined;
  const remote = rec?.npm?.version || cached?.version || '';
  const remoteState = remoteStateOf(localVersion, remote);
  return {
    npmPackage: pkg || (cached?.version ? info.packageName : ''),
    remoteVersion: remote,
    remoteState,
    sourceKind: kind,
    canUpdate: !!rec && kind === 'npm' && remoteState === 'outdated',
    canRemove: !!rec,
  };
}

export interface CheckRow {
  /** 插件 id（加载失败时为空串）。 */
  id: string;
  package: string;
  dir: string;
  source: string;
  /** 探测结果；登记成功时 npm 非空。 */
  npm: NpmOrigin | null;
  /** 探测失败 / 包不存在的原因。 */
  error: string;
  /** 本次结果是否已写进注册表。 */
  registered: boolean;
}

/**
 * 检查全部外部插件的 npm 来源：查到就登记（包名 + 远端版本 + 检查时间），
 * 404 就注销已登记的来源，网络类失败保留原登记不动。
 */
export async function checkExternalPlugins(opts: { force?: boolean } = {}): Promise<CheckRow[]> {
  const loaded = await loadPlugins();
  const records = readExternalRecords();
  const rows: CheckRow[] = [];
  const hits = await Promise.all(
    loaded
      .filter((l) => l.info.external)
      .map(async (l) => {
        const rec = records.find((r) => resolve(r.dir) === resolve(l.info.dir));
        const pkg = rec?.npm?.package || rec?.package || l.info.packageName;
        return { l, rec, pkg, hit: await probeNpm(pkg, opts) };
      }),
  );
  const now = new Date().toISOString();
  let dirty = false;
  for (const { l, rec, pkg, hit } of hits) {
    const base = {
      id: l.plugin?.id || '',
      package: pkg,
      dir: l.info.dir,
      source: l.info.source,
    };
    if (hit.version) {
      if (rec) {
        rec.npm = { package: pkg, version: hit.version, checkedAt: now };
        dirty = true;
      }
      rows.push({ ...base, npm: { package: pkg, version: hit.version, checkedAt: now }, error: '', registered: !!rec });
      continue;
    }
    if (hit.notFound && rec?.npm) {
      delete rec.npm;
      dirty = true;
    }
    rows.push({ ...base, npm: rec?.npm || null, error: hit.error, registered: false });
  }
  if (dirty) writeExternalRecords(records);
  return rows;
}
