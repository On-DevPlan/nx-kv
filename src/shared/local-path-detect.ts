// 本机路径协议的文本识别（纯函数，前后端同口径）：
// 从非代码文本里挑出可点击的 file:// / C:/ / D:/ / POSIX 绝对路径片段。
// 边界剔除标点与协议前缀，避免把普通 URL、nxkv:// 链接或句子误伤成路径。
import { resolveLocalPath, WIN_DRIVE_RE, type PathPlatform } from './local-path.js';

export interface LocalPathHit {
  /** 原文里的起止下标（半开区间） */
  start: number;
  end: number;
  /** 原文片段 */
  raw: string;
  /** 归一化后的本机路径（可直接发给 file.openPath） */
  path: string;
}

const START_RE = /(?<![\w:/\\])(?:file:\/\/\/|file:\/\/|[A-Za-z]:\/{2,}|[A-Za-z]:[\\/]|\/)/gi;
// 中文标点与常见闭合符号不属路径内容，留在纯文本里
const TRAIL_RE = /[，。；：！？、,.!?;:'"`）】》)\]}]+$/;
// 盘符路径后紧跟的中文（非标点、非空白）通常是句子继续，不当作路径字符
const CN_CHAR_RE = /[　-〿㐀-鿿豈-﫿＀-￯]/;

/**
 * 扫描文本里的本机路径片段。
 * 命中的片段互不重叠，且 `raw` 均已被 resolveLocalPath 判为本机路径。
 */
export function detectLocalPath(
  text: string,
  platform?: PathPlatform,
): LocalPathHit[] {
  const s = String(text ?? '');
  if (!s) return [];
  const hits: LocalPathHit[] = [];
  const re = new RegExp(START_RE.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const start = m.index;
    const token = m[0];
    const isDrive = WIN_DRIVE_RE.test(token) || /^[A-Za-z]:\/{2,}/.test(token);    const isSlashOnly = token === '/';
    // 盘符路径若嵌在 http(s):// 等 URL 的路径里，不算本机路径
    if (isDrive && start >= 3) {
      const head = s.slice(Math.max(0, start - 64), start);
      // 找最近一个空格前的 scheme://（URL 从词首起）
      const word = head.slice((head.lastIndexOf(' ') < 0 ? 0 : head.lastIndexOf(' ')) + 1);
      if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(word)) continue;
    }
    if (isSlashOnly) {
      const prev = start > 0 ? (s[start - 1] ?? '') : '';
      if (/[\w:/\\]/.test(prev)) continue;
    }
    let i = start + token.length;
    while (i < s.length) {
      const ch = s[i]!;
      if (/[\s<>"'`]/.test(ch)) break;
      if (ch === ':' && s[i + 1] === '/' && s[i + 2] === '/') break;
      // 盘符路径中遇到中文字符即止（中文文件名仅在 file:// 形态下允许）
      if (isDrive && CN_CHAR_RE.test(ch)) break;
      i += 1;
    }
    const trimmed = s.slice(start, i).replace(TRAIL_RE, '');
    const path = resolveLocalPath(trimmed, platform);
    if (!path) continue;
    const raw = s.slice(start, start + trimmed.length);
    hits.push({ start, end: start + raw.length, raw, path });
    re.lastIndex = start + raw.length;
  }
  return hits;
}
