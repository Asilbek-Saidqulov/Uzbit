import React, { useEffect, useState } from 'react';
import { newYearState } from './newYear';

const pad = (n: number) => String(n).padStart(2, '0');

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

  const targetYear = now.getFullYear() + 1;

  if (state.kind === 'hello') {
    return (
      <div className={`flex flex-col gap-2 border-y border-line py-3.5 ${className}`}>
        <div className="flex items-center justify-between gap-4">
          <span className="label flex items-center gap-2">
            <span aria-hidden="true" className="inline-block h-1.5 w-1.5 bg-accent" />
            1 January
          </span>
          <span className="label text-muted">{now.getFullYear()}</span>
        </div>
        <p className="display text-[clamp(1.6rem,2.6vw,2rem)]">Happy New Year.</p>
      </div>
    );
  }

  const { days, hours, minutes, seconds } = state.parts;
  const units = [
    { value: String(days), label: days === 1 ? 'Day' : 'Days' },
    { value: pad(hours), label: 'Hours' },
    { value: pad(minutes), label: 'Min' },
    { value: pad(seconds), label: 'Sec' },
  ];

  return (
    <div
      role="timer"
      aria-label={`${days} ${days === 1 ? 'day' : 'days'} until the New Year`}
      className={`flex flex-col gap-3 border-y border-line py-3.5 ${className}`}
    >
      <div className="flex items-center justify-between gap-4">
        <span className="label flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-1.5 w-1.5 bg-accent" />
          Until {targetYear}
        </span>
        <span className="label text-muted">01 Jan</span>
      </div>

      <div aria-hidden="true" className="grid grid-cols-4 divide-x divide-line">
        {units.map((u, i) => (
          <div
            key={u.label}
            className={`flex flex-col gap-0.5 ${i === 0 ? 'pr-3' : i === 3 ? 'pl-3' : 'px-3'}`}
          >
            <span className="num tabular-nums text-[1.75rem] leading-none text-ink">{u.value}</span>
            <span className="label text-[0.65rem] text-muted">{u.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};