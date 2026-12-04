import React, { useEffect, useRef } from 'react';

interface RevealProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'li' | 'article' | 'p';
  /** Position in a stagger: each step waits 80ms longer. */
  index?: number;
}

/**
 * Fades and lifts its content in once it scrolls into view. Without scripts, or when
 * IntersectionObserver is missing, the content is simply visible. Focus reveals it too,
 * so keyboard users never land on something invisible.
 */
export const Reveal: React.FC<RevealProps> = ({ as: Tag = 'div', index = 0, className, style, children, ...rest }) => {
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
      { rootMargin: '0px 0px -8% 0px', threshold: 0.05 }
    );
    io.observe(el);
    el.addEventListener('focusin', show, { once: true });
    return () => io.disconnect();
  }, []);

  const Component = Tag as React.ElementType;
  return (
    <Component ref={ref} data-reveal="" className={className} style={{ ...style, '--i': index } as React.CSSProperties} {...rest}>
      {children}
    </Component>
  );
};
