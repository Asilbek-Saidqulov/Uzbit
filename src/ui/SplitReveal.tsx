import React, { useRef } from 'react';
import { useRevealOnView } from './useRevealOnView';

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
 *
 * To compose a headline from several lines, use a plain heading and give each line its own
 * SplitReveal with as="span", className="block" and a larger `delay` for each later line.
 */
export const SplitReveal: React.FC<SplitRevealProps> = ({ text, as: Tag = 'span', className, id, delay = 0, inView = false }) => {
  const ref = useRef<HTMLElement>(null);
  const words = text.split(/\s+/).filter(Boolean);

  useRevealOnView(ref, { enabled: inView });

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