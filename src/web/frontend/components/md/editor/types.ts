import type { BlockAnchor } from '../../../../../shared/blocks/index.js';

export interface FileDropCtx {
  mode?: string;
  insertAt?: number | null;
}

export interface SelectionInfo {
  text: string;
  x: number;
  y: number;
  from: number;
  to: number;
  blockIds: string[];
  markdown: string;
}

export interface EditorApi {
  format?: (op: string) => void;
  turn?: (turnId: string) => void;
  focus?: () => void;
  openFind?: () => void;
  caretFromDiff?: (prev: string, next: string) => void;
  insertAtCursor?: (text: string) => void;
  selectionAnchor?: () => BlockAnchor | null;
  /** 滚到块并闪一下；返回 false = 没找到该块（调用方据此走降级路径） */
  flashBlock?: (blockId: string) => boolean;
  deleteSelection?: () => boolean;
  copySelection?: () => string;
}
