import { useLayoutEffect, useRef } from 'react';

interface TitleAreaProps {
  value: string;
  onTitle?: (v: string, kind?: string) => void;
  placeholder?: string;
  className?: string;
  onFocus?: () => void;
  onEnter?: () => void;
  readOnly?: boolean;
}

export default function TitleArea({ value, onTitle, placeholder, className, onFocus, onEnter, readOnly }: TitleAreaProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const fit = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => fit());
      ro.observe(el);
    } else {
      window.addEventListener('resize', fit);
    }
    return () => {
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', fit);
    };
  }, [value]);

  return (
    <textarea
      ref={ref}
      className={className}
      value={value}
      placeholder={placeholder}
      rows={1}
      spellCheck={false}
      readOnly={readOnly}
      aria-label="标题"
      onChange={(e) => onTitle?.(e.target.value, 'typing')}
      onFocus={onFocus}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onEnter?.();
        }
      }}
    />
  );
}
