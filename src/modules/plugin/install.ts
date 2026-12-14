// 外部插件安装 / 卸载 / 更新：`nx-kv plugin add <目录|npm 包|GitHub 地址>`。
//
// 这里只负责「把插件包放到本机并登记」：目录直接用；npm 装到 $NX_KV_HOME/plugins；
// git 浅克隆到 $NX_KV_HOME/plugins/repos/<name>。
//
// 安全边界：安装任意来源（add）只允许 CLI 调用（action http:null）——装的是第三方代码。
// 面板能点的 update / remove 只作用于已安装的插件：包名取登记 / 插件自己的清单，不接受
// 调用方传包名；删除目录也只在 $NX_KV_HOME/plugins 之内。update 按更新通道分流
// （origin.ts）：npm 走 npm install，git 走 pull --ff-only + 重建，来源不明的拒绝并给下一步。
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { badInput } from '../../core/errors.js';
import {
  externalRoot,
  isUnderExternalRoot,
  readExternalRecords,
  readPluginManifest,
  removeExternalRecord,
  upsertExternalRecord,
  type ExternalPluginRecord,
} from './external.js';
import {
  gitFacts,
  gitRun,
  originOf,
  packageNameOfSpec,
  rememberGitProbe,
  shortSha,
  type GitFacts,
} from './origin.js';
import { loadPlugins, resetPluginCache } from './registry.js';
import { rememberNpmProbe } from './npm.js';

export { packageNameOfSpec } from './origin.js';

/**
 * npm 按 root package.json 重装会把「手放在安装根里」的插件包一并 prune 掉
 * （实测 `npm install --prefix root pkg` 连 `--no-save` 都清 extraneous）。
 * 更新 / 安装前把 node_modules 下的其他插件包备份，装完原样放回——只保插件包，
 * 不保普通依赖（它们按 lock 重装，本来就不该手工放）。
 */
function backupOtherPlugins(root: string, keepPkg: string): { restore: () => void } {
  const nm = join(root, 'node_modules');
  const dirs: Array<{ src: string; name: string }> = [];
  try {
    for (const entry of readdirSync(nm, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('@')) {
        for (const child of readdirSync(join(nm, entry.name), { withFileTypes: true })) {
          if (!child.isDirectory()) continue;
          const dir = join(nm, entry.name, child.name);
          const name = readPluginManifest(dir)?.name;
          if (name && name !== keepPkg) dirs.push({ src: dir, name: `${entry.name}__${child.name}` });
        }
        continue;
      }
      const name = readPluginManifest(join(nm, entry.name))?.name;
      if (name && name !== keepPkg) dirs.push({ src: join(nm, entry.name), name: entry.name });
    }
  } catch {
    return { restore: () => {} }; // 没有 node_modules：无需备份
  }
  if (!dirs.length) return { restore: () => {} };
  const bak = join(root, `.nxkv-plugin-backup-${process.pid}`);
  rmSync(bak, { recursive: true, force: true });
  mkdirSync(bak, { recursive: true });
  const kept: Array<{ from: string; to: string }> = [];
  for (const d of dirs) {
    const to = join(bak, d.name);
    try {
      cpSync(d.src, to, { recursive: true });
      kept.push({ from: to, to: d.src });
    } catch {
      /* 备份失败的包装完丢失也只是回到改动前的 npm 行为 */
    }
  }
  return {
    restore: () => {
      for (const r of kept) {
        if (!existsSync(r.to)) {
          try {
            cpSync(r.from, r.to, { recursive: true });
          } catch {
            /* 放不回去：目录已不在，装完的插件清单会如实显示 */
          }
        }
      }
      try {
        rmSync(bak, { recursive: true, force: true });
      } catch {
        /* 残留目录无害 */
      }
    },
  };
}

export type PluginSourceKind = 'dir' | 'npm' | 'git';

/** `plugin add` 的来源分类结果。 */
export interface ClassifiedSource {
  kind: PluginSourceKind;
  /** 目录：绝对路径；npm：包 spec；git：可 clone 的 URL。 */
  value: string;
}

export interface AddExternalResult {
  package: string;
  dir: string;
  source: string;
  /** 加载成功时的插件 id（失败为空串）。 */
  id: string;
  /** 加载/构建错误；成功为空串。 */
  error: string;
}

const GIT_RE = /^(github:|git\+|git@|ssh:\/\/|https?:\/\/(www\.)?github\.com\/|https?:\/\/.+\.git(?:$|[#?]))/i;
const NPM_SPEC_RE = /^(npm:)?(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(@[\w.^~*xX<>=|-]+)?$/i;

/** 判断来源是目录 / npm 包 / git 地址。目录优先（存在即按目录）。 */
export function classifySource(raw: string, cwd: string = process.cwd()): ClassifiedSource {
  const text = String(raw || '').trim();
  if (!text) throw badInput('用法：nx-kv plugin add <插件目录 | npm 包名 | GitHub 地址>');
  const asDir = resolve(cwd, text);
  if (existsSync(asDir)) {
    if (!statSync(asDir).isDirectory()) throw badInput(`不是目录：${asDir}`);
    return { kind: 'dir', value: asDir };
  }
  if (GIT_RE.test(text)) {
    let url = text;
    if (/^github:/i.test(text)) url = `https://github.com/${text.slice(7)}`;
    else if (/^git\+/i.test(text)) url = text.slice(4);
    if (!/\.git(?:$|[#?])/.test(url) && /^https?:\/\/github\.com\//i.test(url)) {
      url = url.replace(/\/+$/, '') + (url.includes('#') ? '' : '.git');
    }
    return { kind: 'git', value: url };
  }
  if (NPM_SPEC_RE.test(text)) {
    return { kind: 'npm', value: text.replace(/^npm:/i, '') };
  }
  throw badInput(`无法识别来源「${text}」：传已存在的插件目录 / npm 包名（如 nx-kv-db）/ GitHub 地址`);
}

/** 从 git URL 里取仓库名（用于安装目录名）。 */
export function repoNameOfUrl(url: string): string {
  const clean = url.replace(/[#?].*$/, '').replace(/\/+$/, '');
  return basename(clean).replace(/\.git$/i, '') || 'plugin';
}

const GIT_FETCH_TIMEOUT = 15 * 60 * 1000;

/** git 克隆 / 拉取失败的常见原因，翻译成下一步能照做的人话（原始 stderr 仍附在错误里）。 */
function gitFailureHint(err: string): string {
  // GitHub 缺仓报 "Repository not found"，本地路径缺仓报 "does not appear to be a git repository"。
  if (/repository .* not found|does not (?:exist|appear to be a git repository)/i.test(err)) {
    return '远端仓库不存在或不可访问：插件代码推送到该地址了吗（本机开发的插件要先 git push 上去）、地址写对了吗？私有仓还要配好凭据';
  }
  if (/could not read (username|password)|authentication failed|permission denied|publickey/i.test(err)) {
    return 'git 凭据不可用：私有仓要先在本机配好这个远端的访问凭据';
  }
  if (/could not resolve host|timed out|unable to access|connection/i.test(err)) {
    return '连不上 git 远端：网络 / DNS / 代理问题';
  }
  return '';
}

/** git 取仓失败统一报错：原始 stderr 尾部 + 一句诊断。 */
function gitFetchFailure(label: string, res: { out: string; err: string }): never {
  const text = `${res.err || ''}\n${res.out || ''}`;
  const tail = text.trim().split(/\r?\n/).slice(-6).join('\n');
  const hint = gitFailureHint(text);
  throw badInput(`${label}失败：\n${tail}${hint ? `\n→ ${hint}` : ''}`);
}

/** 两种写法是不是同一个仓库（剥 git+ / 协议 / git@ / .git，冒号折成斜杠再比）。 */
function sameGitUrl(a: string, b: string): boolean {
  const norm = (u: string) =>
    String(u || '').trim()
      .replace(/^git\+/i, '')
      .replace(/^(?:https?|ssh|git):\/\//i, '')
      .replace(/^git@/i, '')
      .replace(/\.git$/i, '')
      .replace(/:/g, '/')
      .toLowerCase();
  return norm(a) === norm(b);
}

function quoteArg(value: string): string {
  return /[\s"]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
}

/** 执行一条本机命令；失败抛 badInput（带 stderr 摘要）。 */
function run(cmd: string, args: string[], cwd: string, label: string, timeout = 15 * 60 * 1000): void {
  const win = process.platform === 'win32';
  const bin = win && cmd === 'npm' ? 'npm.cmd' : cmd;
  // Windows 上 .cmd 只能经 shell 启动，args 预拼成引号好的整行；POSIX 必须按 argv 数组 exec——
  // 整行字符串 + shell:false 会被当成带空格的可执行文件名查找（CI 上的 ENOENT 就是这么来的）。
  const opts = { cwd, encoding: 'utf8' as const, timeout, maxBuffer: 16 * 1024 * 1024 };
  const res = win
    ? spawnSync([bin, ...args].map(quoteArg).join(' '), { ...opts, shell: true })
    : spawnSync(bin, args, opts);
  if (res.error) throw badInput(`${label}失败：${res.error.message}`);
  if (res.status !== 0) {
    const tail = String(res.stderr || res.stdout || '').trim().split(/\r?\n/).slice(-6).join('\n');
    throw badInput(`${label}失败（exit ${res.status ?? '?'}）${tail ? `：\n${tail}` : ''}`);
  }
}

function nxkvOf(dir: string): Record<string, any> | null {
  const pkgPath = join(dir, 'package.json');
  if (!existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, any>;
    return pkg?.nxkv && typeof pkg.nxkv === 'object' ? pkg.nxkv : null;
  } catch {
    return null;
  }
}

/**
 * dist 缺失时按 npm 项目自带的 build 脚本构建（目录 / git 来源用）。
 * force = 产物在但可能已过期（git 拉了新提交），也要重跑 build；depsChanged = 依赖清单变了要重装。
 */
function ensureBuilt(dir: string, noBuild: boolean, opts: { force?: boolean; depsChanged?: boolean } = {}): void {
  const nxkv = nxkvOf(dir);
  if (!nxkv || !nxkv.server) throw badInput(`不是 nx-kv 插件包（package.json 缺少 nxkv.server）：${dir}`);
  const server = resolve(dir, String(nxkv.server));
  if (!opts.force && existsSync(server)) return;
  if (noBuild) throw badInput(`插件产物不存在：${server}（去掉 --no-build 让插件自行构建，或先手动 build）`);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, any>;
  if (!pkg?.scripts?.build) {
    if (existsSync(server)) return; // 没有 build 脚本但产物在：随仓库提交的产物，拉完即最新
    throw badInput(`插件产物不存在且没有 build 脚本：${server}`);
  }
  if (opts.depsChanged || !existsSync(join(dir, 'node_modules'))) {
    run('npm', ['install', '--no-audit', '--no-fund'], dir, '安装插件依赖');
  }
  run('npm', ['run', 'build'], dir, '构建插件');
  if (!existsSync(server)) throw badInput(`插件构建后仍未生成 server 产物：${server}`);
}

/** 在 npm 安装根里按包名找插件目录。 */
function findInstalledDir(root: string, packageName: string): string {
  const direct = join(root, 'node_modules', ...packageName.split('/'));
  if (readPluginManifest(direct)) return direct;
  // spec 没给准包名（例如 dist-tag）：扫 node_modules 找带 nxkv 的包
  const nm = join(root, 'node_modules');
  if (!existsSync(nm)) throw badInput(`npm 安装后没有 node_modules：${nm}`);
  const matches: string[] = [];
  for (const entry of readdirSync(nm, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('@')) {
      for (const child of readdirSync(join(nm, entry.name), { withFileTypes: true })) {
        if (!child.isDirectory()) continue;
        const dir = join(nm, entry.name, child.name);
        if (readPluginManifest(dir)) matches.push(dir);
      }
      continue;
    }
    const dir = join(nm, entry.name);
    if (readPluginManifest(dir)) matches.push(dir);
  }
  const exact = matches.find((dir) => readPluginManifest(dir)?.name === packageName);
  if (exact) return exact;
  if (matches.length === 1) return matches[0]!;
  throw badInput(`npm 安装完成，但没有在 ${nm} 里找到包「${packageName}」的 nxkv 清单`);
}

/**
 * 安装并登记一个外部插件。返回加载结果（error 非空时仍已登记，方便用户在设置页看到原因）。
 */
export async function addExternalPlugin(raw: string, opts: { noBuild?: boolean; cwd?: string } = {}): Promise<AddExternalResult> {
  const src = classifySource(raw, opts.cwd || process.cwd());
  const record: ExternalPluginRecord = {
    package: '',
    dir: '',
    source: `${src.kind}:${src.value}`,
    addedAt: new Date().toISOString(),
  };

  if (src.kind === 'dir') {
    record.dir = src.value;
    ensureBuilt(record.dir, !!opts.noBuild);
  } else if (src.kind === 'npm') {
    const root = externalRoot();
    mkdirSync(root, { recursive: true });
    const backup = backupOtherPlugins(root, packageNameOfSpec(src.value));
    try {
      run('npm', ['install', '--prefix', root, '--no-audit', '--no-fund', src.value], root, 'npm 安装插件');
    } finally {
      backup.restore();
    }
    record.dir = findInstalledDir(root, packageNameOfSpec(src.value));
  } else {
    const root = join(externalRoot(), 'repos');
    mkdirSync(root, { recursive: true });
    const name = repoNameOfUrl(src.value);
    const target = join(root, name);
    const fresh = !existsSync(target);
    let fetched: { ok: boolean; out: string; err: string };
    if (fresh) {
      fetched = gitRun(root, ['clone', '--depth', '1', src.value, name], GIT_FETCH_TIMEOUT);
      if (!fetched.ok) throw gitFetchFailure('克隆插件仓库', fetched);
    } else {
      // 复用已有目录只对「同一个仓库的克隆」安全：对着别的仓库 pull 会装错代码，
      // 对着非克隆目录 pull 只会报一堆 git 天书（#373：add 复用目录的 pull 失败）。
      const facts = gitFacts(target, { force: true });
      if (!facts) {
        throw badInput(
          `插件仓库目录已存在但不是可更新的 git 克隆（不是仓库根 / 没有远端 / 没有任何提交）：${target}\n` +
            `→ 删除该目录后重新 nx-kv plugin add ${src.value}`,
        );
      }
      if (!sameGitUrl(facts.url, src.value)) {
        throw badInput(
          `插件仓库目录 ${target} 已是另一个仓库的克隆（origin = ${facts.url}）\n` +
            `→ 要安装 ${src.value} 请先删除该目录`,
        );
      }
      fetched = gitRun(target, ['pull', '--ff-only'], GIT_FETCH_TIMEOUT);
      if (!fetched.ok) throw gitFetchFailure('更新插件仓库', fetched);
    }
    // 克隆成功但根上不是插件包：新鲜的克隆是这次失败安装留下的垃圾，删掉再报错——
    // 否则残留目录会让下一次 add 走 pull 路径，报出更难懂的错。
    if (!readPluginManifest(target)) {
      if (fresh) {
        rmSync(target, { recursive: true, force: true });
        throw badInput(
          /\bempty repository\b/i.test(fetched.err)
            ? '远端仓库是空的：先把插件代码推送上去（nx-kv 插件包在仓库根），再重新安装'
            : '克隆成功，但仓库根不是 nx-kv 插件包（package.json 缺 nxkv.api / nxkv.server），已删除这次克隆',
        );
      }
      throw badInput(`拉取完成，但 ${target} 不是 nx-kv 插件包（package.json 缺 nxkv.api / nxkv.server）`);
    }
    record.dir = target;
    ensureBuilt(target, !!opts.noBuild);
  }

  const manifest = readPluginManifest(record.dir);
  if (!manifest) throw badInput(`插件清单无效（package.json 缺少 nxkv.api / nxkv.server）：${record.dir}`);
  record.package = manifest.name;
  upsertExternalRecord(record);

  resetPluginCache();
  let id = '';
  let error = '';
  try {
    const loaded = await loadPlugins();
    const hit = loaded.find((l) => resolve(l.info.dir) === resolve(record.dir) || l.info.packageName === record.package);
    if (hit?.plugin) id = hit.plugin.id;
    else error = hit?.error || '插件已登记，但加载失败（重启 serve 后可再试）';
  } catch (e) {
    error = String((e as Error).message || e);
  }
  return { package: record.package, dir: record.dir, source: record.source, id, error };
}

/** 卸载登记；`--purge` 只删 $NX_KV_HOME/plugins 下的安装目录（'auto' = 根内才删，根外只注销）。 */
export async function removeExternalPlugin(raw: string, opts: { purge?: boolean | 'auto' } = {}): Promise<{ removed: ExternalPluginRecord[]; purged: string[] }> {
  const target = String(raw || '').trim();
  if (!target) throw badInput('用法：nx-kv plugin remove <插件 id | 包名 | 目录>');
  const records = readExternalRecords();
  const targetAbs = resolve(process.cwd(), target);
  const hits = records.filter(
    (r) => r.package === target || resolve(r.dir) === targetAbs || r.dir === target || r.source === target,
  );
  // 允许按插件 id 卸载：通过加载结果把 id 映射回登记目录。
  if (!hits.length) {
    const loaded = await loadPlugins();
    const byId = loaded.find((l) => l.plugin?.id === target && l.info.external);
    if (byId) {
      const rec = records.find((r) => resolve(r.dir) === resolve(byId.info.dir));
      if (rec) hits.push(rec);
    }
  }
  if (!hits.length) throw badInput(`没有登记为「${target}」的外部插件（nx-kv plugin list 查看）`);
  for (const hit of hits) removeExternalRecord({ dir: hit.dir });
  const purged: string[] = [];
  if (opts.purge) {
    for (const hit of hits) {
      if (!isUnderExternalRoot(hit.dir)) {
        if (opts.purge === 'auto') continue; // 面板卸载：根外的目录只注销，不删
        throw badInput(`拒绝删除安装根之外的目录：${hit.dir}（只移除了登记）`);
      }
      rmSync(hit.dir, { recursive: true, force: true });
      purged.push(hit.dir);
    }
  }
  resetPluginCache();
  return { removed: hits, purged };
}

export interface UpdateExternalResult {
  id: string;
  package: string;
  dir: string;
  /** 走的更新通道。 */
  channel: 'npm' | 'git';
  /** npm：更新前 / 后的 package.json 版本；git：更新前 / 后的 HEAD 短 sha。 */
  from: string;
  to: string;
  /** 进程内 ESM 缓存不会重载新产物：面板 / CLI 都要提示重启 serve 才真正生效。 */
  restartRequired: true;
}

function readVersion(dir: string): string {
  try {
    return String(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version || '');
  } catch {
    return '';
  }
}

async function loadedIdOf(dir: string): Promise<string> {
  try {
    const loaded = await loadPlugins();
    return loaded.find((l) => resolve(l.info.dir) === resolve(dir))?.plugin?.id || '';
  } catch {
    return '';
  }
}

/** 按 id / 包名 / 目录 / 来源字符串定位一个外部插件（登记优先，其次按加载结果）。 */
export async function resolveExternalTarget(
  raw: string,
): Promise<{ dir: string; source: string; packageName: string; rec?: ExternalPluginRecord }> {
  const target = String(raw || '').trim();
  const targetAbs = resolve(process.cwd(), target);
  const rec = readExternalRecords().find(
    (r) => r.package === target || resolve(r.dir) === targetAbs || r.dir === target || r.source === target,
  );
  if (rec) return { dir: rec.dir, source: rec.source, packageName: rec.package, rec };
  // 没登记的（安装根扫描 / env 发现）：按加载结果找目录，来源仍只看插件自己。
  const loaded = await loadPlugins();
  const hit = loaded.find(
    (l) =>
      l.info.external &&
      (l.plugin?.id === target || l.info.packageName === target || resolve(l.info.dir) === targetAbs),
  );
  if (!hit) return { dir: '', source: '', packageName: '' };
  return { dir: hit.info.dir, source: hit.info.source, packageName: hit.info.packageName };
}

/**
 * 更新一个外部插件到最新：按更新通道分流（origin.ts）。
 * npm 通道装到安装根（包名取登记的 npm 来源 / 插件自己的清单，不接受调用方传包名）；
 * git 通道在工作区干净时 pull --ff-only 并重建产物；来源不明的拒绝并给下一步。
 * 更新后清探测缓存；产物要重启 serve 才会被 import 到。
 */
export async function updateExternalPlugin(raw: string): Promise<UpdateExternalResult> {
  const target = String(raw || '').trim();
  if (!target) throw badInput('用法：nx-kv plugin update <插件 id | 包名 | 目录>');
  const { dir, source, packageName, rec } = await resolveExternalTarget(target);
  if (!dir) throw badInput(`没有登记为「${target}」的外部插件（nx-kv plugin list 查看）`);
  const origin = originOf(dir, source, packageName);
  if (origin.channel === 'git' && origin.git) return updateGitPlugin(dir, origin.git, packageName);
  if (origin.channel !== 'npm') {
    throw badInput(`插件「${packageName || dir}」来源不明，无法自动更新：${origin.reason}。${origin.hint}`);
  }

  const pkg = rec?.npm?.package || origin.ref;
  const root = externalRoot();
  const from = readVersion(dir);
  mkdirSync(root, { recursive: true });
  const backup = backupOtherPlugins(root, pkg);
  try {
    run('npm', ['install', '--prefix', root, '--no-audit', '--no-fund', `${pkg}@latest`], root, 'npm 更新插件');
  } finally {
    backup.restore();
  }
  const installed = findInstalledDir(root, pkg);
  const manifest = readPluginManifest(installed);
  if (!manifest) throw badInput(`更新后插件清单无效（package.json 缺少 nxkv.api / nxkv.server）：${installed}`);
  const to = readVersion(installed);
  if (rec) {
    rec.dir = installed;
    rec.package = manifest.name;
    if (rec.npm) rec.npm = { ...rec.npm, package: manifest.name, version: to, checkedAt: new Date().toISOString() };
    upsertExternalRecord(rec);
  }
  resetPluginCache();
  rememberNpmProbe(pkg, to);
  return { id: await loadedIdOf(installed), package: manifest.name, dir: installed, channel: 'npm', from, to, restartRequired: true };
}

/** git 通道更新：工作区（已跟踪文件）干净才 pull --ff-only；拉到新提交后让产物跟上源码。 */
async function updateGitPlugin(dir: string, git: GitFacts, packageName: string): Promise<UpdateExternalResult> {
  const dirty = gitRun(dir, ['status', '--porcelain', '--untracked-files=no']).out.trim();
  if (dirty) {
    const files = dirty.split(/\r?\n/).slice(0, 5).join('\n');
    throw badInput(`插件目录有未提交的改动，先提交或 stash 再更新：\n${files}`);
  }
  // --no-rebase：用户全局 pull.rebase=true 时 --ff-only 会直接报错，这里只接受快进。
  const pull = gitRun(dir, ['pull', '--ff-only', '--no-rebase'], GIT_FETCH_TIMEOUT);
  if (!pull.ok) {
    const tail = (pull.err || pull.out).trim().split(/\r?\n/).slice(-6).join('\n');
    const hint = gitFailureHint(`${pull.err || ''}\n${pull.out || ''}`);
    throw badInput(`git 拉取插件仓库失败${tail ? `：\n${tail}` : ''}${hint ? `\n→ ${hint}` : ''}`);
  }
  const after = gitFacts(dir, { force: true })?.head || git.head;
  if (after !== git.head) {
    const server = String(nxkvOf(dir)?.server || '');
    // 产物被 git 跟踪 = 随仓库提交，拉完即最新；没被跟踪 = 现构建的，必须重建。
    const tracked = !!server && gitRun(dir, ['ls-files', '--error-unmatch', '--', server.replace(/\\/g, '/')]).ok;
    const depsChanged = !!gitRun(
      dir,
      ['diff', '--name-only', git.head, after, '--', 'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'],
    ).out.trim();
    try {
      ensureBuilt(dir, false, { force: !tracked, depsChanged });
    } catch (e) {
      throw badInput(`已拉到 ${shortSha(after)}，但重建产物失败（源码已是新版）：${String((e as Error)?.message || e)}`);
    }
  }
  resetPluginCache();
  const facts = gitFacts(dir, { force: true });
  if (facts) rememberGitProbe(facts);
  return {
    id: await loadedIdOf(dir),
    package: readPluginManifest(dir)?.name || packageName,
    dir,
    channel: 'git',
    from: shortSha(git.head),
    to: shortSha(after),
    restartRequired: true,
  };
}
