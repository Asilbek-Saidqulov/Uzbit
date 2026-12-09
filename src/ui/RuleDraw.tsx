import React, { useRef } from 'react';
import { useRevealOnView } from './useRevealOnView';

interface RuleDrawProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Delay in milliseconds before the rule begins drawing across. */
  delay?: number;
  /** Stronger ink hairline instead of subtle line token. */
  strong?: boolean;
  /** The edge the rule grows from. */
  from?: 'left' | 'right';
}

/**
 * A 1px architectural hairline rule that draws cleanly across
 * once it enters the viewport. Visible immediately without JS or under reduced motion.
 * (The transform origin comes from [data-rule-draw] in index.css.)
 */
export const RuleDraw: React.FC<RuleDrawProps> = ({ delay = 0, strong = false, from = 'left', className = '', style, ...rest }) => {
  const ref = useRef<HTMLDivElement>(null);

  useRevealOnView(ref, { rootMargin: '0px 0px -4% 0px' });

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-rule-draw={from === 'right' ? 'right' : ''}
      className={`h-px w-full ${strong ? 'bg-ink' : 'bg-line'} ${className}`}
      style={{ ...style, '--d': `${delay}ms` } as React.CSSProperties}
      {...rest}
    />
  );
};