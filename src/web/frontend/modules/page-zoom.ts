// 「Ctrl+滚轮缩放」关闭时的页面缩放闸门：拦住 Ctrl+滚轮与 Ctrl 加/减/0。
// 开关打开时什么都不挂，交给浏览器原生缩放（天然适配布局，不引入 CSS zoom 的溢出问题）。
export function installPageZoomGuard(): () => void {
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_' || e.key === '0') {
      e.preventDefault();
    }
  };
  window.addEventListener('wheel', onWheel, { passive: false, capture: true });
  window.addEventListener('keydown', onKey, true);
  return () => {
    window.removeEventListener('wheel', onWheel, true);
    window.removeEventListener('keydown', onKey, true);
  };
}
