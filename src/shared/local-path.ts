// 本机路径协议的解析（纯函数，前后端同口径）：
// 只认 file:// 与本机绝对路径，拒绝带 host 的网络地址与空路径。
// 前端用它做「可点击路径」的边界判定，后端用它做打开前的唯一收口。

/** Windows 盘符绝对路径，如 C:/foo、D:\foo、C://foo。 */
export const WIN_DRIVE_RE = /^[A-Za-z]:[\\/]/;

/** 统一反斜杠并压掉重复斜杠，保留盘符根（C:/）与 POSIX 根（/）。 */
function tidySlashes(s: string): string {
  return s.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '');
}

/** 运行平台的轻量口径（shared 纯函数不引 node:process，浏览器端可用）。 */
export type PathPlatform = 'win32' | 'posix';

const currentPlatform = (): PathPlatform =>
  typeof process !== 'undefined' && process.platform === 'win32' ? 'win32' : 'posix';

/**
 * 输入串 → 可交给操作系统的本机路径；不合法返回空串。
 * 支持 file:///D:/foo、file://D:/foo、D:/foo、D:\foo、C://foo、/abs/path。
 * 拒绝 file://server/share（带 host 的 UNC/网络地址）及任何 http(s)/nxkv 等协议。
 */
export function resolveLocalPath(input: unknown, platform: PathPlatform = currentPlatform()): string {
  let s = String(input ?? '').trim();
  if (!s || /[\x00-\x1f\x7f]/.test(s)) return '';
  const isDriveLike = (v: string) => WIN_DRIVE_RE.test(v) || /^[A-Za-z]:\/{2,}/.test(v);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    // C://foo 是盘符双斜杠写法，不是 URL scheme
    if (isDriveLike(s)) { /* 落到盘符分支 */ }
    else if (/^file:\/\//i.test(s)) {
      s = s.slice('file://'.length);
      // file:///D:/foo 剥掉协议额外斜杠；file://D:/foo 与 file:///tmp/x 保持原样
      if (/^\/[A-Za-z]:[\\/]/.test(s)) s = s.slice(1);
    } else return '';
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !WIN_DRIVE_RE.test(s)) {
    return '';
  }

  s = s.replace(/\\/g, '/');
  const drive = isDriveLike(s);
  if (!drive && !s.startsWith('/')) return '';
  // POSIX 根只在非 Windows 平台认；Windows 上要盘符根
  if (!drive && platform === 'win32') return '';

  const clean = tidySlashes(s);
  if (drive) {
    const m = /^([A-Za-z]:)(\/.*)?$/.exec(clean);
    if (!m) return '';
    return `${m[1]}${m[2] && m[2] !== '/' ? m[2] : '/'}`;
  }
  return clean || '/';
}
