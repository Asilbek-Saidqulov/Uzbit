import React from 'react';

interface HorizonArcProps {
  /** Direction of surface contrast transition. */
  variant?: 'night-to-paper' | 'paper-to-night' | 'night-to-theme';
  className?: string;
}

/**
 * Curved solar-horizon arc transition separating Night and Paper (or active theme) chapters,
 * echoing a luminous atmospheric horizon line across full-bleed sections.
 */
export const HorizonArc: React.FC<HorizonArcProps> = ({ variant = 'night-to-paper', className = '' }) => {
  const fromColor = variant === 'paper-to-night' ? '#F4F3EF' : '#0C0B0A';
  const toColor =
    variant === 'paper-to-night'
      ? '#0C0B0A'
      : variant === 'night-to-theme'
        ? 'rgb(var(--canvas))'
        : '#F4F3EF';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none relative h-16 w-full overflow-hidden sm:h-24 ${className}`}
      style={{ backgroundColor: fromColor }}
    >
      <svg
        viewBox="0 0 1440 120"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id={`horizon-glow-${variant}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(242, 70, 30, 0)" />
            <stop offset="30%" stopColor="rgba(242, 70, 30, 0.72)" />
            <stop offset="50%" stopColor="rgba(244, 243, 239, 0.9)" />
            <stop offset="70%" stopColor="rgba(242, 70, 30, 0.72)" />
            <stop offset="100%" stopColor="rgba(242, 70, 30, 0)" />
          </linearGradient>
        </defs>
        <path d="M0,120 L0,96 Q720,4 1440,96 L1440,120 Z" fill={toColor} />
        <path
          d="M0,96 Q720,4 1440,96"
          fill="none"
          stroke={`url(#horizon-glow-${variant})`}
          strokeWidth="2"
        />
      </svg>
    </div>
  );
};

export default HorizonArc;
