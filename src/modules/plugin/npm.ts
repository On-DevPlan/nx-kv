// 外部插件的 npm 来源：查远端最新版本、登记 npm 来源、版本对齐判定。
//
// 「登记 npm 来源」= 往 settings 注册表的对应行写 npm 字段（包名 + 最近一次查到的远端版本）；
// 没登记过的外部插件（env / home 发现）只进内存缓存，不落盘。
//
// 只对 npm 通道（npm: 登记 / 安装根 node_modules 下的包）登记；git 通道比 git 远端，
// 来源不明的只读探测 npm（给用户一句「npm 上有没有同名包」），不登记——见 origin.ts。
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
import {
  cachedGitProbe,
  gitBindUrlOf,
  originOf,
  probeGit,
  shortSha,
  sourceKindOf,
  type GitProbe,
  type Origin,
  type UpdateChannel,
} from './origin.js';
import { loadPlugins, type PluginPackageInfo } from './registry.js';

export { sourceKindOf } from './origin.js';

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

/** 更新后回填：刚装上的版本就是刚查到的远端版本，省得面板刷新后又显示「未检查」。 */
export function rememberNpmProbe(pkg: string, version: string): void {
  if (!pkg || !version) return;
  cache.set(pkg, { at: Date.now(), hit: { package: pkg, version, error: '', notFound: false } });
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
  /** 更新通道：npm / git / unknown（来源不明，无法自动更新）。 */
  channel: UpdateChannel;
  /** 登记的 npm 来源包名（npm 通道；其余为空串）。 */
  npmPackage: string;
  /** npm 上的最新版本（未登记 / 未检查 = 空串）。 */
  remoteVersion: string;
  /** 本地版本与远端版本是否对齐：aligned / outdated / ahead / unknown。 */
  remoteState: RemoteState;
  /** 发现来源前缀（builtin / dir / npm / git / env / home）。 */
  sourceKind: string;
  /** git 通道：远端 URL / 当前分支 / 本机与远端的短 sha。 */
  gitUrl: string;
  gitBranch: string;
  localRev: string;
  remoteRev: string;
  /** unknown 通道：原因 + 下一步（一句给用户的话）。 */
  originHint: string;
  /** 面板可点的「更新」：npm 通道本地落后于远端 / git 通道本机 HEAD 与远端分支不一致。 */
  canUpdate: boolean;
  /** 面板可点的「绑定 git 来源」：来源不明且有可绑定的 git 地址。 */
  canBind: boolean;
  /** 可绑定的 git 地址（package.json 声明的仓库 / 登记的 git 来源）。 */
  bindUrl: string;
  /** 面板可点的「卸载」：在注册表里有登记。 */
  canRemove: boolean;
}

export function externalStatusOf(info: PluginPackageInfo, localVersion: string): ExternalStatus {
  const rec = recordOf(info);
  const base = {
    channel: 'unknown' as UpdateChannel,
    npmPackage: '',
    remoteVersion: '',
    remoteState: 'unknown' as RemoteState,
    sourceKind: sourceKindOf(info.source),
    gitUrl: '',
    gitBranch: '',
    localRev: '',
    remoteRev: '',
    originHint: '',
    canUpdate: false,
    canBind: false,
    bindUrl: '',
    canRemove: !!rec,
  };
  if (!info.external) return base; // 内置插件随 nx-kv 一起更新，没有自己的通道
  const origin = originOf(info.dir, info.source, info.packageName);
  const channel = origin.channel;
  if (channel === 'npm') {
    const pkg = rec?.npm?.package || origin.ref;
    const remote = rec?.npm?.version || cache.get(pkg)?.hit.version || '';
    const remoteState = remoteStateOf(localVersion, remote);
    return { ...base, channel, npmPackage: pkg, remoteVersion: remote, remoteState, canUpdate: remoteState === 'outdated' };
  }
  if (channel === 'git' && origin.git) {
    const hit = cachedGitProbe(info.dir);
    const remoteHead = hit?.remoteHead || '';
    const remoteState: RemoteState = !remoteHead ? 'unknown' : remoteHead === origin.git.head ? 'aligned' : 'outdated';
    return {
      ...base,
      channel,
      remoteState,
      gitUrl: origin.git.url,
      gitBranch: origin.git.branch,
      localRev: shortSha(origin.git.head),
      remoteRev: shortSha(remoteHead),
      canUpdate: remoteState === 'outdated',
    };
  }
  // 来源不明：npm 探测结果只用来把「下一步」说具体，不改变通道。
  const hit = cache.get(info.packageName)?.hit;
  let next = `点「检查更新」确认 npm 上有没有同名包。${origin.hint}`;
  if (hit?.version) {
    next = `npm 上有 ${info.packageName} v${hit.version}，改从 npm 安装：nx-kv plugin add ${info.packageName}`;
  } else if (hit) {
    next = `${hit.error}。${origin.hint}`;
  }
  const bindUrl = gitBindUrlOf(info.dir, info.source);
  return { ...base, originHint: `${origin.reason}。${next}`, canBind: !!bindUrl, bindUrl };
}

export interface CheckRow {
  /** 插件 id（加载失败时为空串）。 */
  id: string;
  package: string;
  dir: string;
  source: string;
  /** 更新通道。 */
  channel: UpdateChannel;
  /** npm 探测结果；登记成功时 npm 非空。 */
  npm: NpmOrigin | null;
  /** git 远端探测结果（git 通道）。 */
  git: GitProbe | null;
  /** 探测失败 / 包不存在的原因。 */
  error: string;
  /** 本次结果是否已写进注册表。 */
  registered: boolean;
}

/**
 * 按更新通道检查全部外部插件：npm 通道查 npm 并登记（包名 + 远端版本 + 检查时间，
 * 404 注销、网络类失败保留原登记）；git 通道比对远端分支 tip；来源不明的只读探测 npm。
 */
export async function checkExternalPlugins(opts: { force?: boolean } = {}): Promise<CheckRow[]> {
  const loaded = await loadPlugins();
  const records = readExternalRecords();
  const rows: CheckRow[] = [];
  const hits = await Promise.all(
    loaded
      .filter((l) => l.info.external)
      .map(async (l): Promise<{ l: (typeof loaded)[number]; rec?: ExternalPluginRecord; origin: Origin; pkg: string; npm: NpmProbe | null; git: GitProbe | null }> => {
        const rec = records.find((r) => resolve(r.dir) === resolve(l.info.dir));
        const origin = originOf(l.info.dir, l.info.source, l.info.packageName);
        if (origin.channel === 'git') {
          return { l, rec, origin, pkg: l.info.packageName, npm: null, git: await probeGit(l.info.dir, opts) };
        }
        const pkg = origin.channel === 'npm' ? rec?.npm?.package || origin.ref : l.info.packageName;
        return { l, rec, origin, pkg, npm: await probeNpm(pkg, opts), git: null };
      }),
  );
  const now = new Date().toISOString();
  let dirty = false;
  for (const { l, rec, origin, pkg, npm: hit, git } of hits) {
    const base = {
      id: l.plugin?.id || '',
      package: pkg,
      dir: l.info.dir,
      source: l.info.source,
      channel: origin.channel,
    };
    if (origin.channel === 'git') {
      const error = git ? git.error : '目录不是 git 仓库根或没有远端';
      rows.push({ ...base, npm: null, git, error, registered: false });
      continue;
    }
    if (!hit) continue;
    const registrable = origin.channel === 'npm' && !!rec;
    if (hit.version) {
      if (rec && registrable) {
        rec.npm = { package: pkg, version: hit.version, checkedAt: now };
        dirty = true;
      }
      rows.push({ ...base, npm: { package: pkg, version: hit.version, checkedAt: now }, git: null, error: '', registered: registrable });
      continue;
    }
    if (hit.notFound && origin.channel === 'npm' && rec?.npm) {
      delete rec.npm;
      dirty = true;
    }
    rows.push({
      ...base,
      npm: origin.channel === 'npm' ? rec?.npm || null : null,
      git: null,
      error: hit.error,
      registered: false,
    });
  }
  if (dirty) writeExternalRecords(records);
  return rows;
}
