import React, { useEffect, useRef } from 'react';

interface RevealProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'li' | 'article' | 'p' | 'aside' | 'footer';
  /** Position in a stagger: each step waits 75ms longer. */
  index?: number;
  /** Additional base delay in milliseconds. */
  delay?: number;
  /** Reveal style: 'lift' (default fade + rise), 'clip' (editorial mask wipe), or 'fade'. */
  variant?: 'lift' | 'clip' | 'fade';
}

/**
 * Fades and lifts its content in once it scrolls into view. Without scripts, or when
 * IntersectionObserver is missing, the content is simply visible. Focus reveals it too,
 * so keyboard users never land on something invisible.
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
      { rootMargin: '0px 0px -6% 0px', threshold: 0.04 }
    );
    io.observe(el);
    el.addEventListener('focusin', show, { once: true });
    return () => {
      io.disconnect();
      el.removeEventListener('focusin', show);
    };
  }, []);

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
