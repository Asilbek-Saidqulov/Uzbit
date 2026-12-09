import React from 'react';
import { RuleDraw } from '../ui/RuleDraw';
import { SplitReveal } from '../ui/SplitReveal';

interface PageHeadProps {
  /** A short mono label above the title, for example the section name. */
  kicker: string;
  title: string;
  /** One or two sentences under the title. */
  children?: React.ReactNode;
  /** Something that belongs on the right of the title block. */
  aside?: React.ReactNode;
}

/**
 * The opening of every page: a label, a large title that rises into place, a short line,
 * and a hairline that draws itself underneath.
 */
export const PageHead: React.FC<PageHeadProps> = ({ kicker, title, children, aside }) => (
  <header className="flex flex-col gap-8">
    <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <p className="label enter" style={{ '--i': 0 } as React.CSSProperties}>
          {kicker}
        </p>
        <SplitReveal as="h1" text={title} className="display mt-4 block text-[clamp(2.75rem,1.4rem+5.6vw,5.5rem)] leading-[0.94]" />
        {children && (
          <p className="enter mt-5 max-w-[56ch] text-[1rem] leading-relaxed text-muted" style={{ '--i': 3 } as React.CSSProperties}>
            {children}
          </p>
        )}
      </div>
      {aside && (
        <div className="enter shrink-0" style={{ '--i': 4 } as React.CSSProperties}>
          {aside}
        </div>
      )}
    </div>
    <RuleDraw />
  </header>
);