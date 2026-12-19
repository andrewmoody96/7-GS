import { useLayoutEffect, useRef, type ReactNode } from 'react';

/**
 * Text kept on one line: shrinks from `max` toward `min` pixels until it fits its box.
 * Only if it still doesn't fit at `min` does it wrap, so nothing is ever cut off.
 * Redone when the box's width changes or the fonts load.
 */
export function FitLine({ children, max, min, className }: { children: ReactNode; max: number; min: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    const measure = () => {
      el.style.whiteSpace = 'nowrap';
      let size = max;
      el.style.fontSize = `${size}px`;
      while (size > min && el.scrollWidth > box.clientWidth + 0.5) {
        size -= 0.5;
        el.style.fontSize = `${size}px`;
      }
      if (el.scrollWidth > box.clientWidth + 0.5) el.style.whiteSpace = 'normal';
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    let live = true;
    void document.fonts?.ready.then(() => live && measure());
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [children, max, min]);
  return (
    <span ref={ref} className={className} style={{ display: 'block', maxWidth: '100%' }}>
      {children}
    </span>
  );
}
