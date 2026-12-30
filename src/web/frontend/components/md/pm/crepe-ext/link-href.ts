// milkdown 的 link mark toDOM 会 sanitize 掉非 http(s)/mailto/tel/ftp 的 href（nxkv:// → href=""）。
// 后果有二：① 编辑器内复制→粘贴（toDOM 序列化 → parseDOM 读回）把内链变成 [文]() 丢目标（数据丢失）；
// ② 编辑态 DOM 里内链没有 href。两者都从 mark 的 spec.toDOM 出（prosemirror-view 渲染直接读它，
// 剪贴板走按 spec 建的 DOMSerializer），patch spec 一次就都修好。
// 只还原 nxkv://task|ref|repo 原值，其余（javascript: 等）照旧走清洗。
import type { DOMOutputSpec, Mark, Schema } from '@milkdown/prose/model';

const NXKV_HREF = /^nxkv:\/\/(?:task|ref|repo)\//i;
type PatchedToDOM = ((mark: Mark, inline: boolean) => DOMOutputSpec) & { nxkvPatched?: boolean };

export function keepNxkvHref(schema: Schema): void {
  const type = schema.marks.link;
  const base = type?.spec.toDOM as PatchedToDOM | undefined;
  if (!type || !base || base.nxkvPatched) return;
  const patched: PatchedToDOM = (mark, inline) => {
    const spec = base(mark, inline);
    const href = String(mark.attrs.href ?? '');
    const attrs = Array.isArray(spec) ? spec[1] : null;
    if (NXKV_HREF.test(href) && attrs && typeof attrs === 'object') {
      (attrs as Record<string, unknown>).href = href;
    }
    return spec;
  };
  patched.nxkvPatched = true;
  type.spec.toDOM = patched;
  // 缓存的 DOMSerializer 是按旧 spec 建的：清掉，剪贴板序列化才用上补丁
  (schema as unknown as { cached: { domSerializer?: unknown } }).cached.domSerializer = null;
}
