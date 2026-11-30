// 在 FlexLayout 面板里把某个表格行滚到可视区（#219 从分页表格里抽出来）。
//
// 为什么不能用 scrollIntoView：面板内容挂在 FlexLayout 的 tab 里，
// `.flexlayout__tab_moveable` 才是真正的滚动容器，scrollIntoView 在这条链上实测无效，
// 必须自己找到最近的纵向滚动祖先、按它的 scrollTop 算偏移。
export function scrollPageTo(el: HTMLElement | null, where: 'start' | 'center' = 'start'): void {
  if (!el) return;
  let box: Element | null = el.parentElement;
  while (box) {
    const st = getComputedStyle(box);
    if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && box.scrollHeight > box.clientHeight) break;
    box = box.parentElement;
  }
  if (!box) box = document.scrollingElement || document.documentElement;
  const base = box.getBoundingClientRect ? box.getBoundingClientRect().top : 0;
  const offset = el.getBoundingClientRect().top - base;
  const pad = where === 'center' ? (box.clientHeight - el.offsetHeight) / 2 : 12;
  box.scrollTop = Math.max(0, box.scrollTop + offset - pad);
}
