// 可配置快捷键的全局出口（键位来自 keymap.ts，默认 Mod+,）：打开/聚焦设置浮窗。
//
// 判定走 keymap 的 matchesBinding（Mod = Ctrl/⌘，挡按住连发 / 输入法组合），
// 这里只管「按下了要做什么」：打开或聚焦设置浮窗——重复按只聚焦已开的那块，不叠第二个。
import { createComboGate } from './md/doc-keys.js';
import { activeBinding, isKeyCapture, matchesBinding } from './keymap.js';

/** 弹层里按下去不响应：蒙层背后不该被一个按键顶出设置窗。 */
const SKIP = '.pp-back, .md-lightbox';

export function installSettingsShortcut(
  open: () => void,
  getBinding: () => string = () => activeBinding('settings.open'),
): () => void {
  const gate = createComboGate();
  const onKey = (e: KeyboardEvent) => {
    if (isKeyCapture()) return;
    if (!matchesBinding(e, getBinding())) return;
    if (e.target instanceof Element && e.target.closest(SKIP)) return;
    e.preventDefault();
    if (!gate('settings', Date.now())) return;
    open();
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}
