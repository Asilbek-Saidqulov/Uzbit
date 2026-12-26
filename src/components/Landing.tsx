import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useProgressData } from '../lib/ProgressProvider';
import { getTrack, nextIncompleteLesson, TOTAL_LESSONS, TRACKS } from '../data/mathLessons';
import { PROBLEMS } from '../judge/data/problems';
import { LANGUAGE_META } from '../judge/types';
import { lessonPath, PAGE_PATHS } from '../lib/routes';
import { LivePlateCanvas } from '../ui/LivePlateCanvas';
import { HorizonArc } from '../ui/HorizonArc';
import { Reveal } from '../ui/Reveal';
import { RuleDraw } from '../ui/RuleDraw';
import { SplitReveal } from '../ui/SplitReveal';
import { Magnetic } from '../ui/Magnetic';
import { gsap, useGSAP } from '../ui/gsap';
import { getScrollVelocity } from '../ui/SmoothScroll';
import { ExecutionXRay } from './landing/ExecutionXRay';
import { PinnedViewfinder } from './landing/PinnedViewfinder';
import { ContestArenaBand } from './landing/ContestArenaBand';
import { ProblemVault } from './landing/ProblemVault';
import { WorkbenchIndex } from './landing/WorkbenchIndex';
import { NewYearCountdown } from '../snow/NewYearCountdown';
import { KaTeX } from './KaTeX.tsx';

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';

const HERO_PLATES = [
  {
    id: 'prism',
    label: 'Refractive Prism · Execution X-Ray',
    src: `${BASE}plates/hero-prism.jpg`,
    focalX: 0.68,
    focalY: 0.48,
    refraction: 0.95,
  },
  {
    id: 'monolith',
    label: 'Obsidian Monolith · Contest Arena',
    src: `${BASE}plates/arena-monolith.jpg`,
    focalX: 0.72,
    focalY: 0.5,
    refraction: 0.8,
  },
  {
    id: 'lattice',
    label: 'Optical Caustic · Computational Lab',
    src: `${BASE}plates/hero-prism.jpg`,
    focalX: 0.56,
    focalY: 0.42,
    refraction: 1.15,
  },
] as const;

const judgeServiceOn = Boolean((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_JUDGE0_URL);

const RIBBON_EXPRESSIONS = [
  'O(n \\log n)',
  'dp[i] = \\max(a_i,\\; dp[i-1] + a_i)',
  '\\gcd(a, b) = \\gcd(b,\\; a \\bmod b)',
  'T(n) = 2T(n/2) + O(n)',
  'e^{i\\pi} + 1 = 0',
];

const Folio: React.FC<{ n: string; name: string }> = ({ n, name }) => (
  <div className="label flex items-center gap-4">
    <span className="text-ink! tabular-nums">{n}</span>
    <RuleDraw className="w-10! shrink-0" />
    {name}
  </div>
);

const Roll: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="roll">
    <span>{children}</span>
    <span aria-hidden="true">{children}</span>
  </span>
);

/** Velocity-reactive marquee between the hero and the scroll-pinned viewfinder. */
const Interlude: React.FC = () => {
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const skewTo = gsap.quickTo(el, 'skewX', { duration: 0.35, ease: 'power3.out' });
    const update = () => {
      const v = getScrollVelocity();
      skewTo(Math.max(-6, Math.min(6, v * 0.14)));
    };
    gsap.ticker.add(update);
    return () => {
      gsap.ticker.remove(update);
    };
  }, []);

  return (
    <div ref={wrapRef} className="relative w-full overflow-hidden border-y border-line bg-canvas" aria-hidden="true">
      <div className="marquee py-5" style={{ '--marquee-gap': '4rem' } as React.CSSProperties}>
        {[0, 1].map((copy) => (
          <div key={copy} className="marquee-track items-center">
            {RIBBON_EXPRESSIONS.map((formula) => (
              <React.Fragment key={formula}>
                <span className="display shrink-0 whitespace-nowrap text-[clamp(1.9rem,4vw,3.4rem)] leading-none text-ink/85">
                  <KaTeX math={formula} />
                </span>
                <i className="block h-2 w-2 shrink-0 bg-accent" />
              </React.Fragment>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * Coding-first, Night-first full-bleed landing page.
 * Features a 3-plate WebGL Hero with Execution X-Ray + ruler HUD,
 * a scroll-pinned horizontal Viewfinder chapter, Rated Contests (Obsidian Monolith),
 * Solar Horizon arc transitions into the Paper Problem Vault, and an interactive Workbench Index.
 */
export const Landing: React.FC = () => {
  const { user, loading, configured } = useAuth();
  const { doneLessons, attempts } = useProgressData();
  const [plateIdx, setPlateIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const exploreTargetRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

      gsap.from('.hero-stagger', {
        y: 24,
        opacity: 0,
        duration: 0.9,
        stagger: 0.08,
        ease: 'pressProof',
        clearProps: 'transform,opacity',
      });

      gsap.utils.toArray<HTMLElement>('.gsap-numeral').forEach((numEl) => {
        gsap.fromTo(
          numEl,
          { yPercent: 18 },
          {
            yPercent: -18,
            ease: 'none',
            scrollTrigger: {
              trigger: numEl.parentElement ?? numEl,
              start: 'top bottom',
              end: 'bottom top',
              scrub: 0.8,
            },
          },
        );
      });
    },
    { scope: rootRef },
  );

  if (loading) {
    return (
      <p role="status" className="tone-night bg-canvas label py-32 text-center text-ink">
        Opening Uzbit…
      </p>
    );
  }

  const hasLocalProgress = doneLessons.size > 0 || attempts.length > 0;
  const next = nextIncompleteLesson((id) => doneLessons.has(id));

  const primary = user
    ? { to: PAGE_PATHS.dashboard, label: 'Open Dashboard' }
    : configured
      ? { to: PAGE_PATHS.signup, label: 'Create a free account' }
      : { to: PAGE_PATHS.code, label: 'Enter the Arena' };

  const secondary = user
    ? { to: PAGE_PATHS.code, label: 'Enter the Arena' }
    : configured
      ? { to: PAGE_PATHS.login, label: 'Log in' }
      : { to: PAGE_PATHS.curriculum, label: 'Explore learning paths' };

  const languageCount = Object.keys(LANGUAGE_META).length;
  const activePlate = HERO_PLATES[plateIdx];

  const stepPlate = (delta: number) => {
    setPlateIdx((prev) => (prev + delta + HERO_PLATES.length) % HERO_PLATES.length);
  };

  const scrollToExplore = () => {
    exploreTargetRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div ref={rootRef} className="tone-night flex flex-col bg-canvas text-ink">
      {/* =====================================================================
          00 / FULL-BLEED 100SVH HERO — Live Plate + Execution X-Ray + HUD
          ===================================================================== */}
      <section
        aria-labelledby="hero-heading"
        className="relative flex min-h-svh flex-col justify-between overflow-hidden bg-slate-950 pt-14"
      >
        <LivePlateCanvas
          key={activePlate.id}
          src={activePlate.src}
          focalX={activePlate.focalX}
          focalY={activePlate.focalY}
          refraction={activePlate.refraction}
          parallax={0.85}
        />

        {/* Readability gradient scrims */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-linear-to-r from-[#0C0B0A]/92 via-[#0C0B0A]/62 to-[#0C0B0A]/25"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-linear-to-t from-[#0C0B0A] to-transparent"
        />

        <div className="container-shell relative z-10 flex flex-1 flex-col justify-center gap-6 py-6 lg:py-8">
          {hasLocalProgress && (
            <aside
              aria-label="Welcome back"
              className="hero-stagger flex w-full flex-wrap items-center justify-between gap-4 border border-line bg-slate-950/80 px-5 py-3"
            >
              <p className="text-[0.92rem]">
                Welcome back.{' '}
                {next && (
                  <>
                    Next up: <strong className="font-semibold">{next.title}</strong>, in {getTrack(next.trackId)?.title}.
                  </>
                )}
              </p>
              <div className="flex gap-2">
                {next && (
                  <Link to={lessonPath(next.trackId, next.slug)} className="btn btn-primary btn-sm">
                    Continue
                  </Link>
                )}
                <Link to={PAGE_PATHS.dashboard} className="btn btn-secondary btn-sm">
                  Open dashboard
                </Link>
              </div>
            </aside>
          )}

          <div className="grid items-center gap-10 lg:grid-cols-12">
            {/* Left: Monumental Coding & Contest Thesis */}
            <div className="flex flex-col gap-6 lg:col-span-6">
              <div className="hero-stagger flex items-center gap-3">
                <span className="inline-block h-2 w-2 bg-accent" aria-hidden="true" />
                <p className="label text-ink!">Competitive Coding Arena &amp; Computational Lab</p>
              </div>

              <h1 id="hero-heading" className="display text-[clamp(3rem,6.8vw,6.2rem)] leading-[0.91]">
                <SplitReveal as="span" text="Write code that" className="block" />
                <SplitReveal as="span" text="survives contact." delay={320} className="block lg:pl-[8%]" />
              </h1>

              <p className="hero-stagger lede max-w-[38ch] text-[1.2rem]! text-ink/85 sm:text-[1.35rem]!">
                Solve algorithmic challenges across {languageCount} runtimes, inspect every millisecond under load, and climb the rated ladder.
              </p>

              <div className="hero-stagger flex flex-col gap-3 sm:flex-row sm:items-center">
                <Magnetic>
                  <Link to={primary.to} className="btn btn-primary btn-lg">
                    <Roll>{primary.label}</Roll>
                    <span aria-hidden="true" className="btn-arrow">→</span>
                  </Link>
                </Magnetic>
                <Link to={secondary.to} className="btn btn-secondary btn-lg">
                  <Roll>{secondary.label}</Roll>
                </Link>
              </div>

              <NewYearCountdown className="hero-stagger" />
            </div>

            {/* Right: Optical Execution X-Ray Stage */}
            <div className="hero-stagger lg:col-span-6">
              <div className="mb-3 flex items-center justify-between">
                <span className="label flex items-center gap-3 text-ink!">
                  <span className="h-px w-6 bg-accent" aria-hidden="true" />
                  Live Execution X-Ray
                </span>
                <span className="font-label text-[0.625rem] uppercase tracking-[0.12em] text-muted">
                  Hover code to inspect machine cost
                </span>
              </div>
              <ExecutionXRay />
            </div>
          </div>
        </div>

        {/* Bottom Architectural HUD Bar (Scroll cue + Ruler Gauge + Plate Switcher) */}
        <div className="relative z-10 border-t border-line bg-slate-950/85">
          <div className="container-shell flex flex-wrap items-center justify-between gap-4 py-3.5">
            <button
              type="button"
              onClick={scrollToExplore}
              className="group flex items-center gap-3 font-label text-[0.65rem] uppercase tracking-[0.14em] text-ink/85 transition-colors hover:text-ink"
            >
              <span className="grid h-7 w-7 place-items-center rounded-full border border-line transition-colors group-hover:border-accent group-hover:text-accent">
                ↓
              </span>
              <span>Scroll to explore</span>
            </button>

            {/* Ruler Gauge (01 |·······| 03) */}
            <div className="hidden items-center gap-4 md:flex" aria-label="Atmosphere plates">
              <span className="font-label text-[0.65rem] tabular-nums text-ink">
                {String(plateIdx + 1).padStart(2, '0')}
              </span>
              <div className="relative flex items-center gap-2">
                {HERO_PLATES.map((plate, i) => {
                  const active = i === plateIdx;
                  return (
                    <button
                      key={plate.id}
                      type="button"
                      onClick={() => setPlateIdx(i)}
                      aria-label={`Select plate ${i + 1}: ${plate.label}`}
                      aria-pressed={active}
                      className="group flex h-5 items-center px-1"
                    >
                      <span
                        className={`block transition-all duration-300 ${active ? 'h-4 w-0.5 bg-accent' : 'h-2 w-px bg-muted/50 group-hover:bg-ink'
                          }`}
                      />
                    </button>
                  );
                })}
              </div>
              <span className="font-label text-[0.65rem] tabular-nums text-muted">
                {String(HERO_PLATES.length).padStart(2, '0')}
              </span>
              <span className="ml-2 border-l border-line pl-4 font-label text-[0.6rem] uppercase tracking-[0.12em] text-muted">
                {activePlate.label}
              </span>
            </div>

            <div className="flex items-center gap-4">
              <span className="hidden font-label text-[0.625rem] uppercase tracking-[0.12em] text-muted sm:inline">
                {PROBLEMS.length} Problems · {judgeServiceOn ? 'Worker + Judge0' : 'Browser Sandbox'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous hero plate"
                  onClick={() => stepPlate(-1)}
                  className="grid h-7 w-7 place-items-center rounded-full border border-line font-label text-xs text-ink transition-colors hover:border-ink"
                >
                  ←
                </button>
                <button
                  type="button"
                  aria-label="Next hero plate"
                  onClick={() => stepPlate(1)}
                  className="grid h-7 w-7 place-items-center rounded-full border border-accent bg-accent font-label text-xs text-accent-ink transition-opacity hover:opacity-90"
                >
                  →
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Velocity-reactive algorithmic expression ribbon */}
      <div ref={exploreTargetRef}>
        <Interlude />
      </div>

      {/* =====================================================================
          01 / SCROLL-PINNED CLIP-PATH VIEWFINDER (4 Interactive Engine Chapters)
          ===================================================================== */}
      <PinnedViewfinder />

      {/* =====================================================================
          02 / RATED CONTESTS & RATING LADDER (Obsidian Monolith Plate)
          ===================================================================== */}
      <ContestArenaBand />

      {/* Curved Solar Horizon Arc (Night → Paper transition) */}
      <HorizonArc variant="night-to-paper" />

      {/* =====================================================================
          03 / PROBLEM ARCHIVE (Warm Paper Contrast Band)
          ===================================================================== */}
      <ProblemVault />

      {/* Curved Solar Horizon Arc (Paper → Night transition) */}
      <HorizonArc variant="paper-to-night" />

      {/* =====================================================================
          04 / SUPPORTING COMPUTATIONAL TOOLKIT (Interactive Workbench Index)
          ===================================================================== */}
      <section aria-labelledby="toolkit-heading" className="relative overflow-hidden bg-canvas py-24 sm:py-32">
        <svg
          aria-hidden="true"
          viewBox="0 0 320 220"
          className="gsap-numeral pointer-events-none absolute -top-6 right-4 z-0 h-56 w-80 select-none opacity-45 sm:h-72 sm:w-96"
        >
          <text
            x="310"
            y="185"
            textAnchor="end"
            fill="none"
            stroke="rgb(var(--line))"
            strokeWidth="1.25"
            className="num"
            style={{ fontSize: '190px' }}
          >
            04
          </text>
        </svg>

        <div className="container-shell relative z-10 flex flex-col gap-14">
          <div className="grid items-end gap-8 lg:grid-cols-12">
            <Reveal className="flex flex-col gap-5 lg:col-span-7">
              <Folio n="04" name="Explore Every Workbench" />
              <SplitReveal
                as="h2"
                id="toolkit-heading"
                text="Math underneath the code."
                inView
                className="display block text-[clamp(2.4rem,4.6vw,4rem)]"
              />
            </Reveal>
            <p className="max-w-[44ch] text-[1rem] text-muted lg:col-span-5">
              Switch between live Python root solving, 3D polyhedra inspection, graphing, and {TOTAL_LESSONS} guided math &amp; CS notes—all sharing one precision design language.
            </p>
          </div>

          <WorkbenchIndex />
        </div>
      </section>

      {/* =====================================================================
          05 / CLOSING CALL TO ACTION
          ===================================================================== */}
      <section aria-labelledby="final-heading" className="relative border-t border-line bg-canvas py-24 sm:py-32">
        <div className="container-shell flex flex-col items-start gap-10">
          <span className="label text-accent">Ready to compile</span>
          <SplitReveal
            as="h2"
            id="final-heading"
            inView
            text="Your next submission runs in milliseconds."
            className="display block max-w-[16ch] text-[clamp(2.8rem,7vw,6.4rem)] leading-[0.92]"
          />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Magnetic>
              <Link to={PAGE_PATHS.code} className="btn btn-primary btn-lg">
                <Roll>Open Coding Arena</Roll>
                <span aria-hidden="true" className="btn-arrow">→</span>
              </Link>
            </Magnetic>
            <Link to={configured ? PAGE_PATHS.signup : PAGE_PATHS.curriculum} className="btn btn-secondary btn-lg">
              <Roll>{configured ? 'Create a free account' : 'Browse curriculum'}</Roll>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};
