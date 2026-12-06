// 图片块规格（镜像 BlockNote blocks/Image/block.ts：props {url/caption/name/
// previewWidth}、content "none" 叶子节点）。nx-kv 口径：整行 `![alt](url)` 才归
// 本规格（与阅读态 IMG_RE 同式）；多行/畸形变体留给 rawBlock 保字节。
// alt/url 从 IMG_RE 捕获组重构可逐字节还原（`]`/`)` 不入组）；tail 钉住行尾空白。
import { mdNode } from '../../schema.js';
import { isSingleLine } from '../divider/block.js';
import type { MdBlockSpec } from '../registry.js';

/** 与阅读态渲染器 imageSyntax 同式（行尾空白由 tail 钉住）。 */
export const MD_IMAGE_RE = /^!\[([^\]]*)\]\(([^)]+)\)(\s*)$/;

export function parseMdImageLine(line: string): { alt: string; url: string; tail: string } | null {
  const m = MD_IMAGE_RE.exec(line);
  if (!m) return null;
  return { alt: m[1] ?? '', url: m[2] ?? '', tail: m[3] ?? '' };
}

export const imageSpec: MdBlockSpec = {
  type: 'image',
  match: (block) => isSingleLine(block) && MD_IMAGE_RE.test(block),
  parse: (block, schema, id) => {
    const { alt, url, tail } = parseMdImageLine(block)!;
    return mdNode(schema, 'image').createChecked({ id, alt, url, tail });
  },
  serialize: (node) =>
    `![${String(node.attrs.alt ?? '')}](${String(node.attrs.url ?? '')})${String(node.attrs.tail ?? '')}`,
};
