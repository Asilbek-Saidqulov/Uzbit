import React from 'react';
import { filledCells, nextCells } from '../../lib/tierEmblem';
import { tierFor, tierIndex } from '../../lib/scoring';

interface TierEmblemProps {
  rating: number;
  /** Side of one square, in pixels. */
  cell?: number;
  className?: string;
}

/**
 * Your tier as a 3x3 grid of squares: the centre one is the vermilion square from the logo.
 * Filled squares pop in one after another; the squares the next tier adds are outlined a little darker.
 */
export const TierEmblem: React.FC<TierEmblemProps> = ({ rating, cell = 28, className = '' }) => {
  const index = tierIndex(rating);
  const filled = filledCells(index);
  const upNext = new Set(nextCells(index));
  return (
    <div
      role="img"
      aria-label={`${tierFor(rating).tier.name} tier`}
      className={`grid shrink-0 grid-cols-3 ${className}`}
      style={{ gap: Math.max(3, Math.round(cell * 0.22)) }}
    >
      {Array.from({ length: 9 }, (_, i) => {
        const order = filled.indexOf(i);
        const on = order >= 0;
        const look = on ? (i === 4 ? 'bg-accent' : 'bg-ink') : upNext.has(i) ? 'border border-ink/45' : 'border border-line';
        return (
          <span
            key={i}
            aria-hidden="true"
            className={`block ${look} ${on ? 'emblem-cell' : ''}`}
            style={{ width: cell, height: cell, animationDelay: on ? `${200 + order * 90}ms` : undefined }}
          />
        );
      })}
    </div>
  );
};
