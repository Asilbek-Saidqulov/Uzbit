import React, { useEffect, useRef } from 'react';

interface RuleDrawProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Delay in milliseconds before the rule begins drawing across. */
  delay?: number;
  /** Stronger ink hairline instead of subtle line token. */
  strong?: boolean;
}

/**
 * A 1px architectural hairline rule that draws cleanly from left to right
 * once it enters the viewport. Visible immediately without JS or under reduced motion.
 */
export const RuleDraw: React.FC<RuleDrawProps> = ({ delay = 0, strong = false, className = '', style, ...rest }) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const show = () => el.classList.add('is-in');
    if (typeof IntersectionObserver === 'undefined') {
      show();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          show();
          io.disconnect();
        }
      },
      { rootMargin: '0px 0px -4% 0px', threshold: 0.05 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-rule-draw=""
      className={`h-px w-full origin-left ${strong ? 'bg-ink' : 'bg-line'} ${className}`}
      style={{ ...style, '--d': `${delay}ms` } as React.CSSProperties}
      {...rest}
    />
  );
};
