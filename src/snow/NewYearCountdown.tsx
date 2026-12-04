import React, { useEffect, useState } from 'react';
import { newYearState } from './newYear';

const pad = (n: number) => String(n).padStart(2, '0');

const timerBgStyle: React.CSSProperties = {
  backgroundImage: "url('/images/christmas-timer-bg.jpg')",
  backgroundSize: 'cover',
  backgroundPosition: 'center',
  backgroundRepeat: 'no-repeat',
};

/**
 * A hairline countdown to the New Year, shown through December and on 1 January.
 * Leave it anywhere; it renders nothing the rest of the year. Add `?newyear=1` to the address to see it today.
 */
export const NewYearCountdown: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [now, setNow] = useState(() => new Date());
  const force = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('newyear') === '1';
  const state = newYearState(now, force);
  const active = state !== null && state.kind === 'countdown';

  // Tick only while there is something counting.
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [active]);

  if (!state) return null;

  if (state.kind === 'hello') {
    return (
      <div
        style={timerBgStyle}
        className={`relative overflow-hidden rounded-xl border border-line px-7 py-5 flex flex-col gap-3 ${className}`}
      >
        <span className="label">1 January</span>
        <p className="display text-[clamp(1.8rem,3vw,2.4rem)]">Happy New Year.</p>
      </div>
    );
  }

  const { days, hours, minutes, seconds } = state.parts;
  const cells: [number, string][] = [
    [days, days === 1 ? 'day' : 'days'],
    [hours, 'hours'],
    [minutes, 'min'],
    [seconds, 'sec'],
  ];

  return (
    <div
      role="timer"
      aria-label={`${days} ${days === 1 ? 'day' : 'days'} until the New Year`}
      style={timerBgStyle}
      className={`relative overflow-hidden rounded-xl border border-line px-16 py-5 flex flex-col gap-4 sm:gap-6 ${className}`}
    >
      <span className="label">Until the New Year</span>
      <div aria-hidden="true" className="flex gap-6 tabular-nums">
        {cells.map(([value, unit]) => (
          <span key={unit} className="flex flex-col gap-1">
            <span className="num text-[clamp(2rem,3.4vw,2.8rem)]">{pad(value)}</span>
            <span className="label">{unit}</span>
          </span>
        ))}
      </div>
    </div>
  );
};