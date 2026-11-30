// <ScrollArea>：滚动容器的统一入口。
//   视觉在 ./scrollbar.css（默认透明、滚动渐显、停手淡出）；
//   行为在 ./scrollbar.ts（data-sb 标记 + 续时计时）。
//
// 组件只负责三件事：给容器挂 `nx-scroll*` 类、把滚动事件接到行为层、把 ref 透传出去。
// ——不拦截滚动、不改 scrollTop、不做虚拟列表：滚动手感保持浏览器原生。
import { useCallback, useEffect, useRef } from 'react';
import type { HTMLAttributes, Ref, RefObject } from 'react';
import { pulseScrollbar } from './scrollbar.js';
import type { ScrollFadeTarget } from './scrollbar.js';
import './scrollbar.css';

export interface ScrollAreaProps extends HTMLAttributes<HTMLDivElement> {
  /** 滚哪个方向（默认 y）；both = 双向。另一轴一律 hidden，避免出现第二条多余的条。 */
  axis?: 'y' | 'x' | 'both';
  /** true = 滚动条常显；默认 false：滚一下渐显、停手淡出（全站统一口径）。 */
  alwaysVisible?: boolean;
  /** 限高：数字按 px。不给就由父容器决定（父级需有确定高度或 flex 缩）。 */
  maxHeight?: number | string;
  /** React 19 起 ref 是普通 prop：直接落在滚动容器上，调用方可以拿到它 scrollTo。 */
  ref?: Ref<HTMLDivElement>;
}

/**
 * 给**已有**滚动容器补上「滚动渐显」行为（老代码不想包 <ScrollArea> 时用）。
 * `ref` 必须是稳定的 ref 对象（useRef 来的）；元素首次挂载后自动绑定，卸载自动解绑。
 */
export function useAutoHideScrollbar(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const onScroll = (): void => pulseScrollbar(el as unknown as ScrollFadeTarget);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [ref, enabled]);
}

export function ScrollArea({
  axis = 'y',
  alwaysVisible = false,
  maxHeight,
  className,
  style,
  ref,
  children,
  ...rest
}: ScrollAreaProps) {
  const inner = useRef<HTMLDivElement | null>(null);
  useAutoHideScrollbar(inner);

  // 内部 ref 给行为层用，外部 ref 给调用方用：合成一个回调，避免两层包装各拿一半。
  const setNode = useCallback(
    (node: HTMLDivElement | null) => {
      inner.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  const cls = [
    'nx-scroll',
    axis === 'y' ? 'nx-scroll-y' : axis === 'x' ? 'nx-scroll-x' : '',
    alwaysVisible ? 'nx-sb-always' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      {...rest}
      ref={setNode}
      className={cls}
      style={maxHeight === undefined ? style : { maxHeight, ...style }}
    >
      {children}
    </div>
  );
}
