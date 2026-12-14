// 插件版本号的宽松比较（纯函数，npm 远端版本 vs 本地包版本对齐判定用）。
//
// 不引 semver：npm 上插件包的版本号基本都是 x.y.z，够用即可；
// 预发布（1.2.0-beta.1）按「同核心版本下低于正式版」处理。

/** 归一：去掉前缀 v / = / 空白，取核心版本与预发布段。 */
function partsOf(raw: string): { core: number[]; pre: string } {
  const text = String(raw || '').trim().replace(/^[v=\s]+/i, '');
  const dash = text.indexOf('-');
  const core = (dash >= 0 ? text.slice(0, dash) : text).split('.');
  const pre = dash >= 0 ? text.slice(dash + 1) : '';
  return {
    core: core.map((seg) => {
      const n = Number.parseInt(seg, 10);
      return Number.isFinite(n) ? n : 0;
    }),
    pre,
  };
}

/** a<b 回 -1，相等 0，a>b 回 1；空串视为最小。 */
export function compareVersions(a: string, b: string): number {
  const left = String(a || '').trim();
  const right = String(b || '').trim();
  if (!left || !right) return left === right ? 0 : left ? 1 : -1;
  const x = partsOf(left);
  const y = partsOf(right);
  const len = Math.max(x.core.length, y.core.length);
  for (let i = 0; i < len; i += 1) {
    const d = (x.core[i] ?? 0) - (y.core[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}
