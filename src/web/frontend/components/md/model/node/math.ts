// 数学公式（nx-kv 扩展节点，由 remark-math 产 math / inlineMath 节点）。
// 节点类型来自 mdast-util-math 的模块扩充（@types/mdast 本体没有 Math/InlineMath），
// 这里按结构取 value，避免对扩充载入顺序的依赖。
import { renderLatex } from '../ext/latex.js';

export function renderMathBlock(node: { value: string }): string {
  return `<div class="md-math-block">${renderLatex(node.value)}</div>`;
}

export function renderInlineMath(node: { value: string }): string {
  return `<span class="md-math-inline">${renderLatex(node.value)}</span>`;
}
