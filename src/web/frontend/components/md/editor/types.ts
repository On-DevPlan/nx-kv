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
  flashBlock?: (blockId: string) => void;
  deleteSelection?: () => boolean;
  copySelection?: () => string;
}
