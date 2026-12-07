import React, { useEffect, useRef, useState } from 'react';

const reducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A number that counts up to its value when it appears, and again whenever the value changes.
 * With reduced motion, or when rendered on a server, it simply shows the value.
 */
export function useCountUp(target: number, durationMs = 1100): number {
  const [value, setValue] = useState(() => (typeof window === 'undefined' || reducedMotion() ? target : 0));
  const current = useRef(value);

  useEffect(() => {
    if (reducedMotion() || target === current.current) {
      current.current = target;
      setValue(target);
      return;
    }
    const from = current.current;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      const next = Math.round(from + (target - from) * eased);
      current.current = next;
      setValue(next);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);

  return value;
}

export const CountUp: React.FC<{ value: number; suffix?: string }> = ({ value, suffix = '' }) => {
  const shown = useCountUp(value);
  return <span className="tabular-nums">{`${shown}${suffix}`}</span>;
};
