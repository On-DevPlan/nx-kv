// 全局主题常量 + 存储位置 +「工作目录 → 主题 key」的纯解析。
import { basename, join, resolve } from 'node:path';
import { topicKeyOf } from '../../core/topic-key.js';
import { APP_DIR } from '../../core/paths.js';
import { badInput } from '../../core/errors.js';
// #190：全局任务池已删除——队列一律绑定真实目录，CLI 不带 --cwd 时用当前工作目录。

/** 解析要操作的目录：显式 --cwd 优先，缺省用当前进程工作目录。 */
export function resolveCwd(cwd: unknown): string {
  const v = String(cwd ?? '').trim();
  return v ? resolve(v) : process.cwd();
}

// ─── 存储位置（存储进 nxkv.db，见 repo/open.js）───

// 改名前的存储文件（sessiontasks.json）。显式覆盖（NX_KV_LOCALTASK_STORE）时
// 不迁移；新文件缺失时读它（由 import-json 的 findLegacy 兜底）。
export function legacyStorePath(): string | null {
  if (process.env.NX_KV_LOCALTASK_STORE) return null;
  return join(APP_DIR, 'sessiontasks.json');
}
// ─── 工作目录 → 主题 ───────────────────────────────────────────────

/** 归一化后的主题定位结果。 */
export interface NormalizedCwd {
  cwd: string;
  name: string;
  key: string;
}

/**
 * 归一化工作目录并解析主题。
 * @param {string} [raw] 目录路径；缺省/空 → 进程当前 cwd
 * @returns {{cwd:string, key:string}}
 */
export function normalizeCwd(raw?: unknown): NormalizedCwd {
  const trimmed = raw && String(raw).trim() ? String(raw).trim() : '';
  let cwd: string;
  try {
    cwd = resolve(trimmed || process.cwd());
  } catch {
    cwd = process.cwd();
  }
  const name = basename(cwd);
  return { cwd, name, key: topicKeyOf(cwd, '') };
}

// 队列身份：**完整 cwd**（小写折叠）+ 无组上下文——不同路径 = 不同队列。
// **旧 key（`sha1(目录名)`）一律失效、不做别名解析**（设计裁决）：
// 旧 key 只留在 topics.ext.ext_legacy_key 作取证，CLI 提示「旧版 key 请改用 --cwd」。
export function topicKeyFor(name: unknown): string {
  // 保留旧名（几个调用点按名字寻址），但语义只该用于「从 cwd 派生」，不再接受裸目录名。
  return topicKeyOf(String(name ?? ''), '');
}

/** 任务级 / 主题级寻址入参：--key 与 --cwd 二选一（或同时给且一致）。 */
export interface KeyResolveInput {
  key?: string;
  cwd?: string;
}

// 任务级寻址：显式 key 优先，否则按工作目录。
//
// ⚠️ 同时给了 --cwd 与 --key、且两者**指向不同主题**时直接报错（静默以 key 为准会误伤别的队列）。
// 两者指向同一个主题时（脚本常见写法）照常工作。
export function resolveTaskKey({ key: rawKey, cwd: rawCwd }: KeyResolveInput): string {
  if (rawKey && String(rawKey).trim()) {
    const k = String(rawKey).trim();
    if (rawCwd && String(rawCwd).trim()) {
      const byCwd = normalizeCwd(rawCwd).key;
      if (byCwd !== k) {
        throw badInput(
          `--cwd 与 --key 指向不同的主题（--cwd → ${byCwd}，--key → ${k}），请只给一个`
        );
      }
    }
    return k;
  }
  return normalizeCwd(rawCwd).key;
}
// 与 resolveTaskKey 同一套规则（--cwd 与 --key 矛盾时报错），别再各写一份。
export function resolveTopicKey({ key: rawKey, cwd: rawCwd }: KeyResolveInput): string {
  return resolveTaskKey({ key: rawKey, cwd: rawCwd });
}
