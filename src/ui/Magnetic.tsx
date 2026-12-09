import React, { useEffect, useRef } from 'react';

interface MagneticProps {
  /** How much of the pointer's offset from the centre the content follows. */
  strength?: number;
  /** Extra distance around the element in which it already starts to lean toward the pointer. */
  reach?: number;
  children: React.ReactNode;
}

/**
 * Leans its content toward the pointer, then settles back with a long deceleration.
 * While following, the content answers in 0.3s so it feels attached to the pointer; on release it
 * falls back to the slow 0.8s curve of .mag-in in index.css, which is what gives it weight.
 * The pointer is read on the window, so no invisible padding box ever covers a neighbour,
 * and pointer events are handled once per frame.
 * Off for touch input and for reduced motion.
 */
export const Magnetic: React.FC<MagneticProps> = ({ strength = 0.28, reach = 36, children }) => {
  const outer = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fine || calm) return;

    let leaning = false;
    let frame = 0;
    let px = 0;
    let py = 0;

    const reset = () => {
      if (!leaning) return;
      i.style.transition = ''; // back to the slow, weighted release from .mag-in
      i.style.transform = '';
      leaning = false;
    };

    const apply = () => {
      frame = 0;
      // The outer box never moves (only the inner one does), so this rectangle is stable.
      const r = o.getBoundingClientRect();
      const near = px > r.left - reach && px < r.right + reach && py > r.top - reach && py < r.bottom + reach;
      if (!near) {
        reset();
        return;
      }
      const dx = (px - (r.left + r.width / 2)) * strength;
      const dy = (py - (r.top + r.height / 2)) * strength;
      i.style.transition = 'transform 0.3s var(--ease)';
      i.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
      leaning = true;
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      px = e.clientX;
      py = e.clientY;
      if (!frame) frame = requestAnimationFrame(apply);
    };

    const root = document.documentElement;
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('blur', reset);
    // The page moves under a still pointer (smooth scrolling), so a lean from before the scroll would be stale.
    window.addEventListener('scroll', reset, { passive: true });
    root.addEventListener('pointerleave', reset);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('blur', reset);
      window.removeEventListener('scroll', reset);
      root.removeEventListener('pointerleave', reset);
      cancelAnimationFrame(frame);
      reset();
    };
  }, [strength, reach]);

  return (
    <span ref={outer} className="mag">
      <span ref={inner} className="mag-in">
        {children}
      </span>
    </span>
  );
};