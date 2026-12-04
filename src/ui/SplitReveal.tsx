import React from 'react';

interface SplitRevealProps {
  text: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
  className?: string;
  id?: string;
  /** Milliseconds before the first word rises. */
  delay?: number;
}

/**
 * A heading whose words rise out of a mask, one after the other. Mount it with a new `key`
 * to play it again. The words are hidden from assistive tech and the full text is read once.
 */
export const SplitReveal: React.FC<SplitRevealProps> = ({ text, as: Tag = 'span', className, id, delay = 0 }) => {
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <Tag id={id} className={className}>
      <span className="sr-only">{text}</span>
      {words.map((word, i) => (
        <React.Fragment key={i}>
          <span className="word" aria-hidden="true">
            <span style={{ '--i': i, '--d': `${delay}ms` } as React.CSSProperties}>{word}</span>
          </span>
          {i < words.length - 1 ? ' ' : null}
        </React.Fragment>
      ))}
    </Tag>
  );
};
