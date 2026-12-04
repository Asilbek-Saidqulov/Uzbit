import React, { useCallback, useEffect, useRef, useState } from 'react';

const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789/<>_-';
const STEP_MS = 42;
const DURATION_MS = 560;

interface ScrambleProps {
  text: string;
  className?: string;
  /** Play once on mount and whenever the text changes, not only on hover. */
  auto?: boolean;
}

/**
 * Text that resolves left to right out of noise when its button or link is hovered.
 * Meant for the monospaced labels only: every glyph has the same advance, so the width
 * never moves. Screen readers get the real text, never the noise.
 */
export const Scramble: React.FC<ScrambleProps> = ({ text, className, auto = false }) => {
  const [shown, setShown] = useState(text);
  const host = useRef<HTMLSpanElement>(null);
  const frame = useRef(0);

  const play = useCallback(() => {
    cancelAnimationFrame(frame.current);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(text);
      return;
    }
    const start = performance.now();
    let last = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / DURATION_MS);
      if (now - last >= STEP_MS || t === 1) {
        last = now;
        const settled = Math.floor(t * text.length);
        setShown(
          text
            .split('')
            .map((ch, i) => (ch === ' ' || i < settled ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]))
            .join('')
        );
      }
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }, [text]);

  useEffect(() => {
    if (auto) play();
    else setShown(text);
    return () => cancelAnimationFrame(frame.current);
  }, [text, auto, play]);

  useEffect(() => {
    const el = host.current?.closest('button, a') ?? host.current?.parentElement;
    if (!el || auto) return;
    const onEnter = () => play();
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('focus', onEnter);
    return () => {
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('focus', onEnter);
    };
  }, [auto, play]);

  return (
    <span ref={host} className={className}>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
};
