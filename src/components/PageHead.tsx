import React from 'react';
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

/** The opening of every page: a label, a large title that rises into place, and a short line. */
export const PageHead: React.FC<PageHeadProps> = ({ kicker, title, children, aside }) => (
  <header className="flex flex-col gap-6 border-b border-line pb-8 md:flex-row md:items-end md:justify-between">
    <div className="min-w-0">
      <p className="label enter" style={{ '--i': 0 } as React.CSSProperties}>
        {kicker}
      </p>
      <SplitReveal as="h1" text={title} className="display mt-4 block text-[clamp(2.4rem,5.5vw,4.5rem)]" />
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
  </header>
);
