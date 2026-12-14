// 外部插件的更新通道：npm / git / 来源不明（#370）。
//
// 口径：外部插件只有两类能「跟随更新」——npm 包、git 仓库；其余如实报来源不明并给下一步。
// 判定顺序（全部只读）：登记来源（npm: / git:）→ 目录在安装根 node_modules 下（= npm 安装）
// → 目录本身是不是 git 仓库根且配了远端。git 远端比对走 `git ls-remote`，不改工作区。
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { externalRoot } from './external.js';

export type UpdateChannel = 'npm' | 'git' | 'unknown';

const PROBE_TTL_MS = 5 * 60 * 1000;
const LOCAL_TTL_MS = 60 * 1000;
const PROBE_TIMEOUT_MS = 60 * 1000;
const LOCAL_TIMEOUT_MS = 15 * 1000;

/** 来源前缀（builtin / dir / npm / git / env / home）。 */
export function sourceKindOf(source: string): string {
  return String(source || '').split(':')[0] || '';
}

/** 从 npm spec 里取包名（兼容 @scope/name@version）。 */
export function packageNameOfSpec(spec: string): string {
  const text = String(spec || '').replace(/^npm:/i, '');
  const at = text.indexOf('@', text.startsWith('@') ? 1 : 0);
  return at > 0 ? text.slice(0, at) : text;
}

export function shortSha(sha: string): string {
  return String(sha || '').slice(0, 7);
}

/** 同步跑一条 git（不经过 shell；凭据弹窗一律关掉，serve 里没有终端可交互）。 */
export function gitRun(
  dir: string,
  args: string[],
  timeout = LOCAL_TIMEOUT_MS,
): { ok: boolean; out: string; err: string } {
  const res = spawnSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (res.error) return { ok: false, out: '', err: res.error.message };
  return { ok: res.status === 0, out: String(res.stdout || ''), err: String(res.stderr || '') };
}

export interface GitFacts {
  dir: string;
  /** 远端名（origin 优先）。 */
  remote: string;
  /** 远端 URL（展示用）。 */
  url: string;
  /** 当前分支；detached 时为 HEAD。 */
  branch: string;
  /** 本机 HEAD 完整 sha。 */
  head: string;
}

export interface GitProbe extends GitFacts {
  /** 远端分支 tip 的完整 sha；查不到为空串。 */
  remoteHead: string;
  /** 失败原因；成功为空串。 */
  error: string;
}

export type GitProbeFn = (facts: GitFacts) => Promise<{ remoteHead: string; error: string }>;

const localCache = new Map<string, { at: number; hit: GitFacts | null }>();
const remoteCache = new Map<string, { at: number; hit: GitProbe }>();
let probeOverride: GitProbeFn | null = null;

/** 测试注入：替换远端探测实现（单测不触网）。传 null 还原。 */
export function setGitProbeForTest(fn: GitProbeFn | null): void {
  probeOverride = fn;
}

export function clearGitCache(): void {
  localCache.clear();
  remoteCache.clear();
}

/** 更新后回填：刚 pull 到的 HEAD 就是刚看到的远端 tip，省得面板刷新后又显示「未检查」。 */
export function rememberGitProbe(facts: GitFacts): void {
  remoteCache.set(facts.dir, { at: Date.now(), hit: { ...facts, remoteHead: facts.head, error: '' } });
}

function samePath(a: string, b: string): boolean {
  const norm = (p: string) => {
    const r = resolve(p).replace(/\\/g, '/');
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

/**
 * 目录本身是不是 git 仓库根且配了远端；不是则 null。
 * 只认「插件目录 = 仓库根」：嵌在别的仓库里的子目录不算，否则更新会把宿主仓库一起拉下来。
 */
export function gitFacts(dir: string, opts: { force?: boolean } = {}): GitFacts | null {
  const key = resolve(dir);
  const cached = localCache.get(key);
  if (!opts.force && cached && Date.now() - cached.at < LOCAL_TTL_MS) return cached.hit;
  let hit: GitFacts | null = null;
  if (existsSync(key)) {
    const top = gitRun(key, ['rev-parse', '--show-toplevel']);
    if (top.ok && samePath(top.out.trim(), key)) {
      const remotes = gitRun(key, ['remote']).out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const remote = remotes.includes('origin') ? 'origin' : remotes[0];
      if (remote) {
        const url = gitRun(key, ['remote', 'get-url', remote]).out.trim();
        const branch = gitRun(key, ['rev-parse', '--abbrev-ref', 'HEAD']).out.trim();
        const head = gitRun(key, ['rev-parse', 'HEAD']).out.trim();
        if (url && branch && /^[0-9a-f]{40}$/i.test(head)) {
          hit = { dir: key, remote, url, branch, head };
        }
      }
    }
  }
  localCache.set(key, { at: Date.now(), hit });
  return hit;
}

/** 最近一次远端探测结果（纯读缓存，不触网；设置页列表用）。 */
export function cachedGitProbe(dir: string): GitProbe | null {
  return remoteCache.get(resolve(dir))?.hit || null;
}

function runLsRemote(facts: GitFacts): Promise<{ remoteHead: string; error: string }> {
  return new Promise((done) => {
    const ref = facts.branch === 'HEAD' ? 'HEAD' : `refs/heads/${facts.branch}`;
    const child = spawn('git', ['-C', facts.dir, 'ls-remote', '--exit-code', facts.remote, ref], {
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    let out = '';
    let err = '';
    let settled = false;
    const finish = (hit: { remoteHead: string; error: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done(hit);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ remoteHead: '', error: `git 查询超时（${PROBE_TIMEOUT_MS / 1000}s）` });
    }, PROBE_TIMEOUT_MS);
    child.stdout?.on('data', (d) => { out += String(d); });
    child.stderr?.on('data', (d) => { err += String(d); });
    child.on('error', (e) => finish({ remoteHead: '', error: `git 不可用：${e.message}` }));
    child.on('close', (code) => {
      const sha = out.trim().split(/\s+/)[0] || '';
      if (code === 0 && /^[0-9a-f]{40}$/i.test(sha)) {
        finish({ remoteHead: sha, error: '' });
        return;
      }
      const tail = err.trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 200);
      finish({
        remoteHead: '',
        error: code === 2 ? `远端没有分支「${facts.branch}」` : tail || `git ls-remote 退出码 ${code ?? '?'}`,
      });
    });
  });
}

/** 查 git 远端分支 tip（默认吃 5 分钟缓存；force=true 强制重查）。目录不是 git 仓库根时返回 null。 */
export async function probeGit(dir: string, opts: { force?: boolean } = {}): Promise<GitProbe | null> {
  const facts = gitFacts(dir, { force: opts.force });
  if (!facts) return null;
  const cached = remoteCache.get(facts.dir);
  if (!opts.force && cached && Date.now() - cached.at < PROBE_TTL_MS) return cached.hit;
  const res = probeOverride ? await probeOverride(facts) : await runLsRemote(facts);
  const hit: GitProbe = { ...facts, ...res };
  remoteCache.set(facts.dir, { at: Date.now(), hit });
  return hit;
}

export interface Origin {
  channel: UpdateChannel;
  /** npm 包名 / git 远端 URL；unknown 为空串。 */
  ref: string;
  /** git 通道的仓库事实；其余为 null。 */
  git: GitFacts | null;
  /** unknown 的原因（给用户看）。 */
  reason: string;
  /** unknown 的下一步（可照抄执行的命令）。 */
  hint: string;
}

function readPkg(dir: string): Record<string, any> | null {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, any>;
  } catch {
    return null;
  }
}

/** 安装根 node_modules 下的包 = npm 安装；返回包名，不在则空串。 */
function npmInstalledName(dir: string): string {
  const rel = relative(join(externalRoot(), 'node_modules'), resolve(dir));
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return '';
  return String(readPkg(dir)?.name || rel.split(/[\\/]/).join('/'));
}

function repositoryUrl(dir: string): string {
  const repo = readPkg(dir)?.repository;
  const raw = typeof repo === 'string' ? repo : repo?.url;
  return String(raw || '').trim().replace(/^git\+/, '');
}

const UNKNOWN_HINT = 'nx-kv plugin add <npm 包名 | GitHub 地址> 重新安装以登记来源';

/**
 * 可绑定的 git 地址（#372）：登记的 git 来源优先（那本来就是用户给过的），
 * 其次 package.json 声明的仓库；都没有为空串。原样返回（保留 git+ 前缀）——
 * 来源分类（install.ts 的 classifySource）要靠 git+ 前缀认出 git+file / git+ssh 这类写法。
 */
export function gitBindUrlOf(dir: string, source: string): string {
  const kind = sourceKindOf(source);
  if (kind === 'git') return String(source || '').slice(kind.length + 1).trim();
  const repo = readPkg(dir)?.repository;
  const raw = typeof repo === 'string' ? repo : repo?.url;
  return String(raw || '').trim();
}

/** 一个外部插件的更新通道（纯读；不触网）。 */
export function originOf(dir: string, source: string, packageName: string): Origin {
  const kind = sourceKindOf(source);
  const value = String(source || '').slice(kind.length + 1);
  if (kind === 'npm') {
    return { channel: 'npm', ref: packageNameOfSpec(value) || packageName, git: null, reason: '', hint: '' };
  }
  if (kind === 'git') {
    const git = gitFacts(dir);
    if (git) return { channel: 'git', ref: git.url, git, reason: '', hint: '' };
    return {
      channel: 'unknown',
      ref: '',
      git: null,
      reason: '登记为 git 来源，但目录已不是 git 仓库根或没有远端',
      hint: `nx-kv plugin add ${value} 重新克隆`,
    };
  }
  const installed = npmInstalledName(dir);
  if (installed) return { channel: 'npm', ref: installed, git: null, reason: '', hint: '' };
  const git = gitFacts(dir);
  if (git) return { channel: 'git', ref: git.url, git, reason: '', hint: '' };
  const repo = repositoryUrl(dir);
  return {
    channel: 'unknown',
    ref: '',
    git: null,
    reason: '本地目录：不是 npm 安装的，也不是 git 克隆',
    hint: repo ? `package.json 声明的仓库 ${repo}：nx-kv plugin add ${repo}` : UNKNOWN_HINT,
  };
}
