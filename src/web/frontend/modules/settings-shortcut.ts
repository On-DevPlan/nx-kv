// Ctrl/⌘+, 的全局出口：打开/聚焦设置浮窗。
//
// 键位取自「打开首选项」的通用约定（VS Code / Cursor / JetBrains 同款），不另起键位体系。
// 判定与节流全走 doc-keys（已挡按住连发、输入法组合、alt），这里只管「按下了要做什么」：
// 打开或聚焦设置浮窗——重复按只聚焦已开的那块，不会叠出第二个设置。
import { createComboGate, docComboOf } from './md/doc-keys.js';

/** 弹层里按下去不响应：蒙层背后不该被一个按键顶出设置窗。 */
const SKIP = '.pp-back, .md-lightbox';

export function installSettingsShortcut(open: () => void): () => void {
  const gate = createComboGate();
  const onKey = (e: KeyboardEvent) => {
    if (docComboOf(e) !== ',') return;
    if (e.target instanceof Element && e.target.closest(SKIP)) return;
    e.preventDefault();
    if (!gate('settings', Date.now())) return;
    open();
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}
