// 粘贴路径的 <br /> 清洗（#331）：聊天纯文本里的 `<br />` 行经 milkdown 的 markdown
// 粘贴链路变成「只含一个 html 原子的段落」——编辑器里退格/占位行为不对。transformPasted
// 挂视图直接 props（先于插件 props 生效检查），把这种段落换成真空段，当场就是可退格的
// 空行（序列化层面它仍写成 `<br />` 占位行，属 milkdown 原生往返口径，见 crepe-editor
// lastMdRef 注释）。只动顶层整段：行内 `<br>`（句子中间的）是用户原文，不猜语义。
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
