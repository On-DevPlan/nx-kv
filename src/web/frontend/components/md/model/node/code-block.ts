// fenced 代码块（镜像 milkdown preset-commonmark node/code-block）。
// 语言标记写进 data-lang 供样式层显示角标；不做语法高亮（零依赖取向）。
// 未闭合 fence remark 按 CommonMark 口径处理（到文末），body 只做转义。
import type { Code } from 'mdast';
import { esc, type RenderCtx } from '../types.js';

export function renderCodeBlock(node: Code, _ctx: RenderCtx): string {
  const lang = String(node.lang ?? '').trim();
  const attr = lang ? ` data-lang="${esc(lang)}"` : '';
  return `<pre class="mdw-code"${attr}><code>${node.value ? esc(node.value) + '\n' : ''}</code></pre>`;
}
