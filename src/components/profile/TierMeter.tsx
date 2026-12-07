import React, { useEffect, useState } from 'react';
import { tierFor } from '../../lib/scoring';

/** A hairline bar showing how far through the current tier you are. */
export const TierBar: React.FC<{ rating: number; className?: string }> = ({ rating, className = '' }) => {
  const t = tierFor(rating);
  const percent = Math.round(t.share * 100);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <div
      role="progressbar"
      aria-label={t.next ? `Progress to ${t.next.name}` : 'Top tier reached'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={`h-[3px] w-full max-w-xs bg-line ${className}`}
    >
      <div
        className="h-full bg-ink transition-[width] duration-[1400ms] ease-[var(--ease)] motion-reduce:transition-none"
        style={{ width: ready ? `${percent}%` : '0%' }}
      />
    </div>
  );
};

/** The tier name, what is left to the next one, and the bar. */
export const TierMeter: React.FC<{ rating: number }> = ({ rating }) => {
  const t = tierFor(rating);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted">
        <span className="text-ink">{t.tier.name}</span>
        {t.next ? ` · ${t.toNext} to ${t.next.name}` : ' · top tier'}
      </p>
      <TierBar rating={rating} />
    </div>
  );
};
