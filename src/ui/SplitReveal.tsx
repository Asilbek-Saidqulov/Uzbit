import React, { useEffect, useRef } from 'react';

interface SplitRevealProps {
  text: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
  className?: string;
  id?: string;
  /** Milliseconds before the first word rises. */
  delay?: number;
  /** Trigger word rise only when scrolled into view instead of immediately on mount. */
  inView?: boolean;
}

/**
 * A heading whose words rise out of a mask, one after another. Mount it with a new `key`
 * to play it again. The words are hidden from assistive tech and the full text is read once.
 */
export const SplitReveal: React.FC<SplitRevealProps> = ({ text, as: Tag = 'span', className, id, delay = 0, inView = false }) => {
  const ref = useRef<HTMLElement>(null);
  const words = text.split(/\s+/).filter(Boolean);

  useEffect(() => {
    if (!inView) return;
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
      { rootMargin: '0px 0px -6% 0px', threshold: 0.05 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [inView]);

  const Component = Tag as React.ElementType;
  return (
    <Component ref={ref} id={id} data-split-reveal={inView ? 'scroll' : undefined} className={className}>
      <span className="sr-only">{text}</span>
      {words.map((word, i) => (
        <React.Fragment key={i}>
          <span className="word" aria-hidden="true">
            <span style={{ '--i': i, '--d': `${delay}ms` } as React.CSSProperties}>{word}</span>
          </span>
          {i < words.length - 1 ? ' ' : null}
        </React.Fragment>
      ))}
    </Component>
  );
};
