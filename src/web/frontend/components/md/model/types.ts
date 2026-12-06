// 渲染上下文与 HTML 转义（model 层的公共契约）。
// ctx.inline / ctx.flow 是 render.ts 绑定好的递归出口——节点渲染器经 ctx 回调
// 主分派，避免 node/ ⇄ render.ts 循环 import（旧管线的 BlockCtx 同一思路）。
import type { BlockContent, PhrasingContent } from 'mdast';

export interface RenderCtx {
  /** HTML 转义（& < > " '）。 */
  esc(s: unknown): string;
  /** 双链已解析名集合（normalizeWikiTarget 口径，含 path 与文件名）。 */
  knownNames: Set<string> | null;
  /** ref 链接的 refId → 文档标题映射（#168）。 */
  refTitles: Map<string, string>;
  /** 图片名 → URL 映射（v1 草稿 name→dataURL 兜底）。 */
  imgMap: Record<string, string>;
  /** 已分配的标题锚点 id（同文内不撞）。 */
  usedIds: Set<string>;
  /** 脚注 label → 编号（按**定义顺序**编号，沿用旧口径）。 */
  footnoteNos: Map<string, number>;
  /** 引用式链接 definition 查表（label 小写 → url；未命中返回空串）。 */
  urlOfDefinition(label: string): string;
  /** 行内 phrasing 渲染；inLink=已在 <a> 内，不再产出嵌套链接。 */
  inline(children: PhrasingContent[], inLink?: boolean): string;
  /** 块级流渲染（引用/列表项/脚注正文递归用）。 */
  flow(children: BlockContent[]): string;
}

const ESC_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function esc(s: unknown): string {
  return String(s).replace(/[&<>"']/g, (c) => ESC_MAP[c] ?? c);
}
