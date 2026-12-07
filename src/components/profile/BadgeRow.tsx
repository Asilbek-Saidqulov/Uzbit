import React from 'react';
import type { Badge } from '../../lib/badges';
import { Reveal } from '../../ui/Reveal';

/** Earned badges are solid; locked ones are outlines that say what to do. Always a next goal in sight. */
export const BadgeRow: React.FC<{ badges: Badge[] }> = ({ badges }) => (
  <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-4">
    {badges.map((b, i) => (
      <Reveal
        as="li"
        key={b.id}
        index={i % 4}
        className={`flex items-start gap-3 border-t py-4 transition-colors duration-500 ease-[var(--ease)] ${
          b.earned ? 'border-ink' : 'border-line hover:border-ink/45'
        }`}
      >
        <span
          aria-hidden="true"
          className={`mt-[0.4rem] h-[10px] w-[10px] shrink-0 transition-transform duration-500 ease-[var(--ease)] ${
            b.earned ? 'bg-ink' : 'border border-line'
          }`}
        />
        <span className="flex flex-col gap-1">
          <span className={b.earned ? 'text-ink' : 'text-muted'}>{b.label}</span>
          <span className="label">{b.earned ? 'Earned' : b.hint}</span>
        </span>
      </Reveal>
    ))}
  </ul>
);
