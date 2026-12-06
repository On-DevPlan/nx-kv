// 解析内核：remark unified 管线（**镜像 @milkdown/transformer 的内核选型**——
// milkdown 的语法层不自写解析，依赖同一组 remark/micromark 包）。
// 产出 mdast，渲染见 render.ts 的逐节点分派（镜像 preset-commonmark/preset-gfm 结构）。
// nx-kv 特有语法（fileId 图片、nxkv 链接、双链、callout、==高亮==、LaTeX）不在解析层，
// 在 node//mark/ 渲染器与 ext.ts 里接管——解析层保持纯 CommonMark+GFM。
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { unified } from 'unified';
import type { Root } from 'mdast';
import { downgradeBogusInlineMath } from './ext/math-guard.js';

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

/** markdown 源 → mdast（GFM 表格/删除线/任务框/脚注/自动链接 + math 节点在内；
 * 误配的行内公式——value 里还有裸 `$`——退回文本，见 ext/math-guard.ts）。 */
export function parseMd(src: string): Root {
  const tree = processor.parse(src) as Root;
  downgradeBogusInlineMath(tree as never, src);
  return tree;
}
