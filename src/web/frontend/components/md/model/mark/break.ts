// 硬换行（`行尾两个空格` 或 `\`，镜像 milkdown preset-commonmark mark/break）
// 与软换行视觉口径一致：块内换行渲染 <br>（块模型观感，软换行在 text 值里处理）。
import type { Break } from 'mdast';

export function renderBreak(_node: Break): string {
  return '<br>';
}
