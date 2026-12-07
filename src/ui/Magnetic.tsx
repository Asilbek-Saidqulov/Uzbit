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
 * The pointer is read on the window, so no invisible padding box ever covers a neighbour.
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
    const reset = () => {
      if (leaning) {
        i.style.transform = '';
        leaning = false;
      }
    };
    const onMove = (e: PointerEvent) => {
      const r = o.getBoundingClientRect();
      const near =
        e.clientX > r.left - reach && e.clientX < r.right + reach && e.clientY > r.top - reach && e.clientY < r.bottom + reach;
      if (!near) {
        reset();
        return;
      }
      const dx = (e.clientX - (r.left + r.width / 2)) * strength;
      const dy = (e.clientY - (r.top + r.height / 2)) * strength;
      i.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
      leaning = true;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('blur', reset);
    document.addEventListener('mouseleave', reset);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('blur', reset);
      document.removeEventListener('mouseleave', reset);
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
