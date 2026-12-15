// Ctrl/⌘+S 的全局出口（键位来自 keymap.ts，默认 Mod+S）。
//
// 浏览器把它当「保存网页」：任何页面按下去都会弹原生保存框，还可能顺手存下一份 HTML。
// 这里在 window 捕获阶段统一吞掉默认行为，再把「该存什么」按**焦点所在面板**分发——
// 哪个面板注册了保存职责就存哪个（registerSaveScope），多页签并排时不会存错页。
import { createComboGate } from './md/doc-keys.js';
import { activeBinding, isKeyCapture, parseBinding } from './keymap.js';

export interface SaveScope {
  /** 面板根节点：用来判断这次按键的焦点属于谁。 */
  root: { contains(node: unknown): boolean };
  save: () => void;
}

/** 弹层里的 Ctrl+S 不属于任何面板：只吞默认行为，不保存背后那一页。 */
const SKIP = '.pp-back, .md-lightbox';

/**
 * 选中本次按键该交给谁：先按焦点归属，再回落到最近聚焦过的面板；
 * 只剩一个面板时（刚打开、还没聚焦过）就用它。
 */
export function pickSaveScope<T extends SaveScope>(
  list: readonly T[], target: unknown, active: T | null,
): T | null {
  if (target != null) {
    for (const s of list) if (s.root.contains(target)) return s;
  }
  if (active) return active;
  return list.length === 1 ? list[0] ?? null : null;
}

const scopes = new Set<SaveScope>();
let active: SaveScope | null = null;
const gate = createComboGate();

export function registerSaveScope(scope: SaveScope): () => void {
  scopes.add(scope);
  return () => {
    if (!scopes.delete(scope)) return;
    if (active === scope) active = null;
  };
}

export function installSaveShortcut(
  getBinding: () => string = () => activeBinding('panel.save'),
): () => void {
  const remember = (e: Event) => {
    const hit = pickSaveScope([...scopes], e.target, null);
    if (hit) active = hit;
  };
  const onKey = (e: KeyboardEvent) => {
    if (isKeyCapture()) return;
    const p = parseBinding(getBinding());
    if (!p) return;
    if (!(e.ctrlKey || e.metaKey) || e.repeat || e.isComposing || e.keyCode === 229) return;
    if (!!e.altKey !== p.alt) return;
    if (String(e.key || '').toLowerCase() !== p.key) return;
    e.preventDefault();      // 浏览器「保存网页」永不触发，任何页面都一样
    e.stopPropagation();     // 一份保存只走这一条路，别让编辑器 keymap 再存一次
    if (!!e.shiftKey !== p.shift) return;  // 另存为 / 非绑定组合同样不弹，但不保存
    if (e.target instanceof Element && e.target.closest(SKIP)) return;
    const hit = pickSaveScope([...scopes], e.target, active);
    if (!hit || !gate('save', Date.now())) return;
    hit.save();
  };
  window.addEventListener('pointerdown', remember, true);
  window.addEventListener('focusin', remember, true);
  window.addEventListener('keydown', onKey, true);
  return () => {
    window.removeEventListener('pointerdown', remember, true);
    window.removeEventListener('focusin', remember, true);
    window.removeEventListener('keydown', onKey, true);
  };
}
