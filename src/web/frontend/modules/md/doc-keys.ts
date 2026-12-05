export interface DocKeyLike {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export const COMBO_GAP_MS = 400;

export function docComboOf(e: DocKeyLike): string | null {
  if (e.altKey || !(e.metaKey || e.ctrlKey) || e.repeat || e.isComposing || e.keyCode === 229) return null;
  const k = String(e.key || '').toLowerCase();
  return k.length === 1 ? k : null;
}

export function createComboGate(gapMs: number = COMBO_GAP_MS) {
  const last = new Map<string, number>();
  return (key: string, now: number = Date.now()) => {
    const prev = last.get(key);
    if (prev != null && now - prev < gapMs) return false;
    last.set(key, now);
    return true;
  };
}
