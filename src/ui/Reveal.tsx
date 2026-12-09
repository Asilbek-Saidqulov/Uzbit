import React, { useRef } from 'react';
import { useRevealOnView } from './useRevealOnView';

interface RevealProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'li' | 'article' | 'p' | 'aside' | 'footer' | 'header' | 'figure' | 'ul' | 'ol';
  /** Position in a stagger: each step waits 75ms longer. */
  index?: number;
  /** Additional base delay in milliseconds. */
  delay?: number;
  /**
   * Reveal style:
   * - 'lift' (default): fade and rise
   * - 'fade': opacity only
   * - 'clip': editorial mask wipe, top to bottom
   * - 'wipe' / 'wipe-l' / 'wipe-up': clip-path wipes from the right edge, the left edge and the bottom edge.
   *   Put an img, picture, video or canvas as a direct child and it also eases out of a 1.18 scale as the wipe opens.
   */
  variant?: 'lift' | 'clip' | 'fade' | 'wipe' | 'wipe-l' | 'wipe-up';
}

/** Longest entrance transition in index.css (1.05s on transform and clip-path, 1.6s on a wiped image) plus a margin. */
const ENTRANCE_MS = 1800;

/**
 * Fades and lifts its content in once it scrolls into view. Without scripts, or when
 * IntersectionObserver is missing, the content is simply visible. Focus reveals it too,
 * so keyboard users never land on something invisible. When the entrance is over the element
 * is marked `is-done`, so it stops carrying its stagger delay into later hovers and state changes.
 */
export const Reveal: React.FC<RevealProps> = ({
  as: Tag = 'div',
  index = 0,
  delay = 0,
  variant = 'lift',
  className,
  style,
  children,
  ...rest
}) => {
  const ref = useRef<HTMLElement>(null);

  useRevealOnView(ref, {
    threshold: 0,
    rootMargin: '0px 0px 120px 0px',
    revealOnFocus: true,
    settleMs: delay + index * 75 + ENTRANCE_MS,
  });

  const Component = Tag as React.ElementType;
  return (
    <Component
      ref={ref}
      data-reveal={variant}
      className={className}
      style={{ ...style, '--i': index, '--d': `${delay}ms` } as React.CSSProperties}
      {...rest}
    >
      {children}
    </Component>
  );
};