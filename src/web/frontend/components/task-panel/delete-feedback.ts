// 删除反馈只走一条路：有撤回窗时只弹撤回窗，没有撤回能力时才退回普通 toast。
// #226：此前多处「先 toast 已删除、再弹撤回窗」，同一次删除出现两条「已删除」。
import type { UndoDeleteItem } from './undo-delete.js';

/** 发起删除反馈：`undo` 在场就交给撤回窗，否则用 fallback toast；两者不会同时触发。 */
export function notifyDeleted(
  undo: ((item: UndoDeleteItem) => void) | null | undefined,
  item: UndoDeleteItem,
  toastFallback: () => void,
): void {
  if (undo) {
    undo(item);
    return;
  }
  toastFallback();
}
