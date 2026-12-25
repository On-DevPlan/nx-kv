// 目录要求表单的路径创建：相对路径落到仓库根，D:/… 或 /… 这类绝对路径按原值处理。
// 只创建、不覆盖；失败原因直接抛给表单展示。
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

const MAX_PATH_LEN = 1000;

export interface PathTarget {
  /** 表单里保存的值：相对路径保持相对，绝对路径保留盘符 / 根。 */
  path: string;
  /** 真正落盘的绝对路径。 */
  absolute: string;
  isAbsolute: boolean;
}

export interface PathInfo extends PathTarget {
  exists: boolean;
  /** 已存在时的类型；不存在为空串。 */
  type: 'dir' | 'file' | '';
}

function textOf(raw: unknown): string {
  const value = String(raw ?? '').replace(/\\/g, '/').trim();
  if (!value || value === '/' || /^[A-Za-z]:\/$/.test(value)) return value;
  return value.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
}

function looksAbsolute(value: string): boolean {
  return /^([A-Za-z]:\/|\/)/.test(value);
}

/** 相对路径按段校验：拒绝空段、`.`、`..` 与盘符，避免越出仓库根。 */
function relativeOf(value: string): string {
  const trimmed = value.replace(/^(\.\/)+/, '');
  const segs = trimmed.split('/');
  if (!trimmed || segs.some((seg) => !seg || seg === '.' || seg === '..')) {
    throw new Error(`非法路径：${value}`);
  }
  if (/[:*?"<>|]/.test(trimmed)) throw new Error(`路径包含非法字符：${value}`);
  return segs.join('/');
}

function repoRootOf(raw: unknown, ctxRoot: unknown): string {
  const root = String(raw ?? '').trim() || String(ctxRoot ?? '').trim();
  if (!root) throw new Error('没有仓库根目录，无法创建（请先选择仓库）');
  if (!isAbsolute(root)) throw new Error(`仓库根目录不是绝对路径：${root}`);
  return root;
}

/** 解析「要创建到哪」，不碰磁盘。 */
export function resolvePathTarget(
  ctx: { topic?: { repoRoot?: string } | null },
  input: { path?: unknown; repoRoot?: unknown },
): PathTarget {
  const value = textOf(input.path);
  if (!value) throw new Error('路径不能为空');
  if (value.length > MAX_PATH_LEN) throw new Error(`路径最多 ${MAX_PATH_LEN} 字`);
  if (looksAbsolute(value)) {
    if (value === '/' || /^[A-Za-z]:\/$/.test(value)) throw new Error('需要完整的目录 / 文件名');
    return { path: value, absolute: resolve(value), isAbsolute: true };
  }
  const rel = relativeOf(value);
  const root = repoRootOf(input.repoRoot, ctx.topic?.repoRoot);
  return { path: rel, absolute: resolve(root, rel), isAbsolute: false };
}

function existingType(target: string): 'dir' | 'file' | '' {
  if (!existsSync(target)) return '';
  try {
    return statSync(target).isDirectory() ? 'dir' : 'file';
  } catch {
    return 'file';
  }
}

/** 查路径是否存在：绝对路径没有目录树可列，表单靠它决定给不给「创建」。 */
export function pathInfoOf(
  ctx: { topic?: { repoRoot?: string } | null },
  input: { path?: unknown; repoRoot?: unknown },
): PathInfo {
  const target = resolvePathTarget(ctx, input);
  const type = existingType(target.absolute);
  return { ...target, exists: !!type, type };
}

/** 创建目录 / 文件；相对路径支持 a/b/c 多级，缺的父目录自动补齐。 */
export function createPathOf(
  ctx: { topic?: { repoRoot?: string } | null },
  input: { path?: unknown; repoRoot?: unknown; kind?: unknown },
): PathInfo {
  const kind = input.kind === 'file' ? 'file' : input.kind === 'dir' ? 'dir' : '';
  if (!kind) throw new Error('kind 只能是 dir 或 file');
  const target = resolvePathTarget(ctx, input);
  const existed = existingType(target.absolute);
  if (existed) throw new Error(`目标已存在（${existed === 'dir' ? '目录' : '文件'}）：${target.path}`);
  try {
    if (kind === 'dir') {
      mkdirSync(target.absolute, { recursive: true });
    } else {
      mkdirSync(dirname(target.absolute), { recursive: true });
      writeFileSync(target.absolute, '', { flag: 'wx' });
    }
  } catch (e) {
    throw new Error(`创建失败：${String((e as Error)?.message || e)}`);
  }
  return { ...target, exists: true, type: kind };
}
