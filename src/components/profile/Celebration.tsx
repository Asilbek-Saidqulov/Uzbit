import React, { useEffect, useRef, useState } from 'react';
import { TierEmblem } from './TierEmblem';

interface CelebrationProps {
  /** Rating just earned. */
  gain: number;
  /** Rating after earning it. */
  rating: number;
  /** The new tier's name, when this solve moved you up one. */
  tierUp: string | null;
  next: string | null;
  toNext: number;
  onDone: () => void;
}

/**
 * The moment a problem is solved for the first time: a burst of squares, the points earned,
 * and, when it happens, the new tier. It fades by itself.
 */
export const Celebration: React.FC<CelebrationProps> = ({ gain, rating, tierUp, next, toNext, onDone }) => {
  const [shown, setShown] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const hold = tierUp ? 7000 : 5000;
    const show = window.requestAnimationFrame(() => setShown(true));
    const hide = window.setTimeout(() => setShown(false), hold);
    const finish = window.setTimeout(() => done.current(), hold + 900);
    return () => {
      window.cancelAnimationFrame(show);
      window.clearTimeout(hide);
      window.clearTimeout(finish);
    };
  }, [tierUp]);

  return (
    <div
      role="status"
      className="pointer-events-none fixed bottom-6 right-4 z-[61] flex w-[min(22rem,calc(100vw-2rem))] items-center justify-between gap-5 border border-ink bg-canvas px-5 py-4 transition-[opacity,transform] duration-700 ease-[var(--ease)] sm:right-6"
      style={{ opacity: shown ? 1 : 0, transform: shown ? 'none' : 'translateY(14px)' }}
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-end gap-3">
          <span className="relative">
            <span className="num text-[3rem] leading-none">+{gain}</span>
            {Array.from({ length: 10 }, (_, i) => {
              const angle = (i / 10) * Math.PI * 2;
              const distance = 54 + (i % 3) * 14;
              const size = 4 + (i % 3) * 2;
              return (
                <span
                  key={i}
                  aria-hidden="true"
                  className={`burst-piece absolute left-1/2 top-1/2 ${i % 5 === 0 ? 'bg-accent' : 'bg-ink'}`}
                  style={
                    {
                      width: size,
                      height: size,
                      '--dx': `${Math.round(Math.cos(angle) * distance)}px`,
                      '--dy': `${Math.round(Math.sin(angle) * distance)}px`,
                      animationDelay: `${250 + i * 25}ms`,
                    } as React.CSSProperties
                  }
                />
              );
            })}
          </span>
          <span className="label pb-1">rating</span>
        </div>
        <p className="text-[0.95rem]">
          {tierUp ? (
            <>
              New tier: <span className="font-medium">{tierUp}</span>
            </>
          ) : next ? (
            <span className="text-muted">
              {toNext} to {next}
            </span>
          ) : (
            <span className="text-muted">Top tier</span>
          )}
        </p>
      </div>
      {tierUp && <TierEmblem rating={rating} cell={12} />}
    </div>
  );
};
