// 标题锚点 id：同文多同名自动 -2/-3…（纯函数，阅读态渲染与目录共用）。
export function headingAnchorId(text: string, used?: Set<string> | null): string {
  const base = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\w一-鿿-]+/g, '')
    .slice(0, 48) || 'h';
  let id = base;
  let n = 2;
  while (used && used.has(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  if (used) used.add(id);
  return id;
}
