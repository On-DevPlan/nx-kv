// 粘贴路径的 <br /> 清洗（#331）：聊天纯文本里的 `<br />` 行经 milkdown 的 markdown
// 解析变成「只含一个 html 原子的段落」，序列化原样吐回——空行永久变 <br />。
// transformPasted 挂视图直接 props（先于插件 props 生效检查），把这种段落换成真空段
// （空段序列化 = 空行，空行语义保住）。只动顶层整段：行内 `<br>`（句子中间的）是
// 用户原文，交给编辑者自己处理，不猜语义。
import { Fragment, Slice } from '@milkdown/prose/model';
import type { Node as PmNode } from '@milkdown/prose/model';

/** 整段（或整行）只有 <br> 变体。 */
const BR_ONLY = /^[ \t]*(?:<br[ \t]*\/?[ \t]*>)+[ \t]*$/i;

const isBrOnlyParagraph = (node: PmNode): boolean => {
  if (node.type.name !== 'paragraph' || node.childCount !== 1) return false;
  const only = node.child(0);
  return only.type.name === 'html' && BR_ONLY.test(String(only.attrs.value ?? ''));
};

export function stripPastedBr(slice: Slice): Slice {
  // 开口切片（贴进引用块 / 列表内部）顶层语义不完整，保守放行不洗
  if (slice.openStart || slice.openEnd) return slice;
  const blocks: PmNode[] = [];
  let changed = false;
  slice.content.forEach((node) => {
    // 嵌套结构（引用块 / 列表）顶层拦不到，先保平铺——聊天复制的主流就是平铺段落
    if (isBrOnlyParagraph(node)) {
      blocks.push(node.type.create(node.attrs, Fragment.empty, node.marks));
      changed = true;
    } else {
      blocks.push(node);
    }
  });
  return changed ? new Slice(Fragment.fromArray(blocks), slice.openStart, slice.openEnd) : slice;
}
