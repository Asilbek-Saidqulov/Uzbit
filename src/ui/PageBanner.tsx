import React from 'react';
import { LivePlateCanvas } from './LivePlateCanvas';
import { SplitReveal } from './SplitReveal';
import { HorizonArc } from './HorizonArc';

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';

export type PlateTheme = 'prism' | 'monolith';

const PLATE_CONFIG: Record<PlateTheme, { src: string; focalX: number; focalY: number; refraction: number }> = {
  prism: { src: `${BASE}plates/hero-prism.jpg`, focalX: 0.7, focalY: 0.48, refraction: 0.85 },
  monolith: { src: `${BASE}plates/arena-monolith.jpg`, focalX: 0.74, focalY: 0.5, refraction: 0.75 },
};

interface PageBannerProps {
  kicker: string;
  title: string;
  lead?: React.ReactNode;
  aside?: React.ReactNode;
  footer?: React.ReactNode;
  plate?: PlateTheme;
  /** Render curved Solar Horizon Arc below the dark hero banner when transitioning into a Paper body. */
  horizon?: boolean;
  /** Keep compact padding for dense workspaces. */
  compact?: boolean;
  children?: React.ReactNode;
}

/**
 * Full-bleed edge-to-edge Night architectural hero stage for subpages.
 * Projects a WebGL2 key-art shader plate behind monumental Newsreader typography,
 * optionally closing with a curved Solar Horizon Arc into the Paper content below.
 */
export const PageBanner: React.FC<PageBannerProps> = ({
  kicker,
  title,
  lead,
  aside,
  footer,
  plate = 'prism',
  horizon = false,
  compact = false,
  children,
}) => {
  const cfg = PLATE_CONFIG[plate];

  return (
    <div className="tone-night relative w-full bg-slate-950 text-[#F4F3EF]">
      <section className={`relative overflow-hidden ${compact ? 'py-10 lg:py-12' : 'py-14 lg:py-20'}`}>
        <LivePlateCanvas
          src={cfg.src}
          focalX={cfg.focalX}
          focalY={cfg.focalY}
          refraction={cfg.refraction}
          parallax={0.65}
        />

        {/* Readability vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-linear-to-r from-[#0C0B0A]/94 via-[#0C0B0A]/76 to-[#0C0B0A]/45"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-linear-to-t from-[#0C0B0A] to-transparent"
        />

        <div className="container-shell relative z-10 flex flex-col gap-10">
          <div className="grid items-end gap-10 lg:grid-cols-12">
            <div className="flex flex-col gap-4 lg:col-span-7">
              <div className="flex items-center gap-3">
                <span className="h-1.5 w-1.5 bg-accent" aria-hidden="true" />
                <p className="label text-ink!">{kicker}</p>
              </div>
              <SplitReveal
                as="h1"
                text={title}
                className="display block text-[clamp(2.6rem,5.4vw,4.9rem)] leading-[0.93]"
              />
              {lead && (
                <div className="max-w-[50ch] text-[1.02rem] leading-relaxed text-muted">
                  {lead}
                </div>
              )}
            </div>

            {aside && <div className="lg:col-span-5">{aside}</div>}
          </div>

          {children}

          {footer && <div className="border-t border-line pt-5">{footer}</div>}
        </div>
      </section>

      {horizon && <HorizonArc variant="night-to-theme" />}
    </div>
  );
};

export default PageBanner;
