// 块 ID 发号：16 hex 小写（与 ref id / fileId 的 id 家族同口径）。
//
// 为什么不用 node:crypto：shared 是同构纯层（禁 node:*）→ 用 globalThis.crypto
// （Node 22 与浏览器都有）。块 ID 不涉安全——它只是「同一篇正文里的块身份」，
// 泄露/伪造没有意义，因此无 webcrypto 的极老环境允许退化为 Math.random。

/** 发一个新块 ID（16 hex 小写）。 */
export function newBlockId(): string {
  const c = (globalThis as unknown as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint8Array(8);
    c.getRandomValues(buf);
    let out = '';
    for (const b of buf) out += b.toString(16).padStart(2, '0');
    return out;
  }
  const rnd = (): string => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return rnd() + rnd();
}
