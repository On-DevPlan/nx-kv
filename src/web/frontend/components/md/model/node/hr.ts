// 分隔线（镜像 milkdown preset-commonmark node/hr）。
import type { ThematicBreak } from 'mdast';

export function renderThematicBreak(_node: ThematicBreak): string {
  return '<hr class="md-divider">';
}
