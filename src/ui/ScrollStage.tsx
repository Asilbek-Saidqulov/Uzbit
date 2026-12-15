import React, { useRef } from 'react';
import { gsap, ScrollTrigger, useGSAP } from './gsap';

interface ScrollStageProps {
  pageKey: string;
  enabled: boolean;
  children: React.ReactNode;
}

/**
 * Applies cohesive GSAP ScrollTrigger scroll choreography to subpages
 * (`/learn`, `/dashboard`, `/leaderboard`, `/learn/formulas`, `/u/:username`)
 * using transform-only motion so full text contrast is always preserved.
 */
export const ScrollStage: React.FC<ScrollStageProps> = ({ pageKey, enabled, children }) => {
  const stageRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!enabled) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

      const root = stageRef.current;
      if (!root) return;

      const blocks = gsap.utils.toArray<HTMLElement>(
        root.querySelectorAll('section, article, .scroll-band'),
      );

      blocks.forEach((el, idx) => {
        if (idx === 0) return;

        gsap.fromTo(
          el,
          { y: 24 },
          {
            y: 0,
            duration: 0.78,
            ease: 'pressProof',
            clearProps: 'transform',
            scrollTrigger: {
              trigger: el,
              start: 'top 90%',
              once: true,
            },
          },
        );
      });

      ScrollTrigger.refresh();
    },
    { scope: stageRef, dependencies: [pageKey, enabled] },
  );

  return (
    <div ref={stageRef} className="flex flex-1 flex-col">
      {children}
    </div>
  );
};

export default ScrollStage;
