// 外部插件安装 / 卸载：`nx-kv plugin add <目录|npm 包|GitHub 地址>`。
//
// 这里只负责「把插件包放到本机并登记」：
//   · 目录：直接用（缺 dist 且声明了 build 时按需构建）；
//   · npm：npm install --prefix $NX_KV_HOME/plugins <spec>，再从 node_modules 找 nxkv 包；
//   · git：git clone --depth 1 到 $NX_KV_HOME/plugins/repos/<name>，按需 npm install + build。
//
// 安全边界：只允许 CLI 调用（action http:null）；安装/构建第三方代码属于本机可信操作。
// 加载器不关心来源，只读登记表里的绝对目录（见 external.ts）。
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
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
import { loadPlugins, resetPluginCache } from './registry.js';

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

/** 从 npm spec 里取包名（兼容 @scope/name@version）。 */
export function packageNameOfSpec(spec: string): string {
  const text = spec.replace(/^npm:/i, '');
  const at = text.indexOf('@', text.startsWith('@') ? 1 : 0);
  return at > 0 ? text.slice(0, at) : text;
}

/** 从 git URL 里取仓库名（用于安装目录名）。 */
export function repoNameOfUrl(url: string): string {
  const clean = url.replace(/[#?].*$/, '').replace(/\/+$/, '');
  return basename(clean).replace(/\.git$/i, '') || 'plugin';
}

function quoteArg(value: string): string {
  return /[\s"]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
}

/** 执行一条本机命令；失败抛 badInput（带 stderr 摘要）。 */
function run(cmd: string, args: string[], cwd: string, label: string, timeout = 15 * 60 * 1000): void {
  const bin = process.platform === 'win32' && cmd === 'npm' ? 'npm.cmd' : cmd;
  const line = [bin, ...args].map(quoteArg).join(' ');
  const res = spawnSync(line, {
    cwd,
    shell: process.platform === 'win32',
    encoding: 'utf8',
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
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

/** dist 缺失时按 npm 项目自带的 build 脚本构建（目录 / git 来源用）。 */
function ensureBuilt(dir: string, noBuild: boolean): void {
  const nxkv = nxkvOf(dir);
  if (!nxkv || !nxkv.server) throw badInput(`不是 nx-kv 插件包（package.json 缺少 nxkv.server）：${dir}`);
  const server = resolve(dir, String(nxkv.server));
  if (existsSync(server)) return;
  if (noBuild) throw badInput(`插件产物不存在：${server}（去掉 --no-build 让插件自行构建，或先手动 build）`);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, any>;
  if (!pkg?.scripts?.build) {
    throw badInput(`插件产物不存在且没有 build 脚本：${server}`);
  }
  if (!existsSync(join(dir, 'node_modules'))) {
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
    run('npm', ['install', '--prefix', root, '--no-audit', '--no-fund', src.value], root, 'npm 安装插件');
    record.dir = findInstalledDir(root, packageNameOfSpec(src.value));
  } else {
    const root = join(externalRoot(), 'repos');
    mkdirSync(root, { recursive: true });
    const name = repoNameOfUrl(src.value);
    const target = join(root, name);
    if (existsSync(target)) {
      run('git', ['-C', target, 'pull', '--ff-only'], target, '更新插件仓库');
    } else {
      run('git', ['clone', '--depth', '1', src.value, target], root, '克隆插件仓库');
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

/** 卸载登记；`--purge` 只删 $NX_KV_HOME/plugins 下的安装目录。 */
export async function removeExternalPlugin(raw: string, opts: { purge?: boolean } = {}): Promise<{ removed: ExternalPluginRecord[]; purged: string[] }> {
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
        throw badInput(`拒绝删除安装根之外的目录：${hit.dir}（只移除了登记）`);
      }
      rmSync(hit.dir, { recursive: true, force: true });
      purged.push(hit.dir);
    }
  }
  resetPluginCache();
  return { removed: hits, purged };
}
