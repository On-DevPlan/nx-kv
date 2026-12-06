// 列表（镜像 milkdown preset-gfm 的 list-item / task-list-item + preset-commonmark 的
// bullet-list / ordered-list：mdast 里四个概念合成一条 list 分派）。
// 任务框沿用旧渲染器 DOM 口径：li.todo/.done + span.mdw-cb（☑/☐）——点击切换按
// 出现顺序数第 n 个（md-edit-ops），标签结构不能变。首项序号 > 1 输出 start（CommonMark）。
import type { List, ListItem, BlockContent, PhrasingContent } from 'mdast';
import type { RenderCtx } from '../types.js';

const CB_DONE = '☑';
const CB_TODO = '☐';

/** 一个 li 的可见内容：首段 + 附加段（<br> 连接）+ 嵌套子块。 */
function liBody(node: ListItem, ctx: RenderCtx): string {
  const paras: PhrasingContent[][] = [];
  const subs: BlockContent[] = [];
  for (const c of node.children) {
    if (c.type === 'paragraph') paras.push(c.children);
    else subs.push(c as BlockContent);
  }
  const inner = paras.map((p) => ctx.inline(p)).join('<br>');
  return inner + ctx.flow(subs);
}

export function renderList(node: List, ctx: RenderCtx): string {
  const tag = node.ordered ? 'ol' : 'ul';
  const start = node.ordered && (node.start ?? 1) > 1 ? ` start="${node.start}"` : '';
  const lis = node.children.map((item) => {
    const body = liBody(item, ctx);
    if (item.checked == null) return `<li>${body}</li>`;
    return item.checked
      ? `<li class="done"><span class="mdw-cb" aria-hidden="true">${CB_DONE}</span>${body}</li>`
      : `<li class="todo"><span class="mdw-cb" aria-hidden="true">${CB_TODO}</span>${body}</li>`;
  });
  return `<${tag}${start}>${lis.join('')}</${tag}>`;
}
