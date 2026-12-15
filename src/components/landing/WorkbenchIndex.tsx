import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { TOTAL_LESSONS, TRACKS } from '../../data/mathLessons';
import { PAGE_PATHS } from '../../lib/routes';
import { LandingLab } from './LandingLab';

const SolidShowcase = React.lazy(() => import('./SolidShowcase'));
const SOLID_FALLBACK = <div className="tone-night aspect-[5/4] w-full border border-line bg-panel" aria-hidden="true" />;

interface WorldSpec {
  id: 'roots' | 'solids' | 'graph' | 'curriculum';
  num: string;
  title: string;
  tag: string;
  description: string;
  to: string;
  cta: string;
}

const WORLDS: readonly WorldSpec[] = [
  {
    id: 'roots',
    num: '01',
    title: 'Live Equation & Code Sync',
    tag: 'Python + Graph',
    description: 'Drag any quadratic coefficient and watch the roots and Python traceback update in lockstep.',
    to: PAGE_PATHS.code,
    cta: 'Open Sandbox',
  },
  {
    id: 'solids',
    num: '02',
    title: '3D Polyhedra Inspector',
    tag: 'Three.js · Geometry',
    description: 'Rotate Platonic solids in WebGL while vertices, edges, faces, and Euler invariants calculate live.',
    to: PAGE_PATHS.geometry,
    cta: 'Open 3D Geometry',
  },
  {
    id: 'graph',
    num: '03',
    title: 'Interactive Function Grapher',
    tag: 'JSXGraph · Calculus',
    description: 'Plot arbitrary curves, derivatives, tangent slopes, and definite integrals in one instrument.',
    to: PAGE_PATHS.graphing,
    cta: 'Launch Grapher',
  },
  {
    id: 'curriculum',
    num: '04',
    title: `${TOTAL_LESSONS} Interactive Math & CS Notes`,
    tag: `${TRACKS.length} Guided Tracks`,
    description: 'Visual intuition across algebra, calculus, probability, and discrete math supporting algorithmic thinking.',
    to: PAGE_PATHS.curriculum,
    cta: 'Browse All Paths',
  },
];

/**
 * Interactive 2-column Workbench Index inspired by editorial preview explorers.
 * Keeps math, 3D, and curriculum tools compact and explorable without eclipsing coding.
 */
export const WorkbenchIndex: React.FC = () => {
  const [active, setActive] = useState<WorldSpec['id']>('roots');
  const [solidMounted, setSolidMounted] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (active === 'solids') setSolidMounted(true);
  }, [active]);

  const current = WORLDS.find((w) => w.id === active) ?? WORLDS[0];
  const currentIdx = WORLDS.findIndex((w) => w.id === active);

  return (
    <div ref={hostRef} className="grid items-start gap-10 lg:grid-cols-12">
      {/* Left: Live Preview Stage */}
      <div className="flex flex-col gap-3 lg:col-span-7">
        <div className="flex items-center justify-between border border-line bg-panel px-4 py-2.5">
          <span className="flex items-center gap-2.5 font-label text-[0.65rem] uppercase tracking-[0.12em] text-ink">
            <span className="h-1.5 w-1.5 bg-accent" aria-hidden="true" />
            {String(currentIdx + 1).padStart(2, '0')} / {String(WORLDS.length).padStart(2, '0')} · {current.title}
          </span>
          <Link to={current.to} className="font-label text-[0.625rem] uppercase tracking-[0.12em] text-accent hover:underline">
            {current.cta} ↗
          </Link>
        </div>

        {/* Keep LandingLab mounted (hidden via display when inactive) so SSR and quick toggle stay instant */}
        <div className={active === 'roots' ? 'block' : 'hidden'}>
          <LandingLab />
        </div>

        {active === 'solids' && (
          <div data-cursor="view" data-cursor-label="Drag">
            {solidMounted ? (
              <Suspense fallback={SOLID_FALLBACK}>
                <SolidShowcase />
              </Suspense>
            ) : (
              SOLID_FALLBACK
            )}
          </div>
        )}

        {active === 'graph' && (
          <div className="flex min-h-[24rem] flex-col justify-between border border-line bg-panel p-8">
            <div className="flex items-center justify-between border-b border-line pb-4">
              <span className="label text-accent">Instrument · JSXGraph</span>
              <span className="font-mono text-xs text-muted">f(x) = x³ − 3x</span>
            </div>
            <svg viewBox="0 0 600 220" className="my-6 w-full" aria-hidden="true">
              <line x1="0" y1="110" x2="600" y2="110" stroke="rgb(var(--line))" strokeWidth="1" />
              <line x1="300" y1="0" x2="300" y2="220" stroke="rgb(var(--line))" strokeWidth="1" />
              <path
                d="M 40,200 C 160,20 220,20 300,110 C 380,200 440,200 560,20"
                fill="none"
                stroke="rgb(var(--ink))"
                strokeWidth="2.5"
              />
              <line x1="150" y1="30" x2="450" y2="190" stroke="rgb(var(--accent))" strokeWidth="1.5" strokeDasharray="5 5" />
              <circle cx="300" cy="110" r="5" fill="rgb(var(--accent))" />
            </svg>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="max-w-[42ch] text-[0.95rem] text-muted">{current.description}</p>
              <Link to={PAGE_PATHS.graphing} className="btn btn-primary btn-sm">
                Launch Grapher →
              </Link>
            </div>
          </div>
        )}

        {active === 'curriculum' && (
          <div className="grid gap-3 border border-line bg-panel p-6 sm:grid-cols-2">
            {TRACKS.map((t, i) => (
              <Link
                key={t.id}
                to={`/learn/${t.id}`}
                className="group flex flex-col justify-between border border-line bg-canvas p-5 transition-colors hover:border-ink/40"
              >
                <div className="flex items-baseline justify-between">
                  <span className="font-label text-[0.65rem] tabular-nums text-accent">{String(i + 1).padStart(2, '0')}</span>
                  <span className="font-label text-[0.625rem] uppercase tracking-[0.1em] text-muted">
                    {t.lessons.length} lessons
                  </span>
                </div>
                <div className="mt-4">
                  <h3 className="display text-[1.45rem] text-ink">{t.title}</h3>
                  <p className="mt-1 text-[0.88rem] text-muted">{t.blurb}</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Right: Numbered Interactive Selector Index */}
      <div className="flex flex-col border-t border-line lg:col-span-5">
        {WORLDS.map((item) => {
          const isSelected = item.id === active;
          return (
            <div
              key={item.id}
              className={`relative border-b border-line transition-colors ${
                isSelected ? 'bg-panel/60' : 'hover:bg-panel/30'
              }`}
            >
              {isSelected && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px] bg-accent" />}
              <div className="flex items-start justify-between gap-4 p-5 sm:p-6">
                <button
                  type="button"
                  onClick={() => setActive(item.id)}
                  onMouseEnter={() => setActive(item.id)}
                  className="flex flex-1 flex-col items-start text-left"
                >
                  <div className="flex items-center gap-3">
                    <span className={`font-label text-[0.68rem] tabular-nums ${isSelected ? 'text-accent' : 'text-muted'}`}>
                      {item.num}
                    </span>
                    <span className="font-label text-[0.625rem] uppercase tracking-[0.12em] text-muted">
                      {item.tag}
                    </span>
                  </div>
                  <span className="display mt-2 text-[1.6rem] leading-tight text-ink sm:text-[1.85rem]">
                    {item.title}
                  </span>
                  {isSelected && (
                    <span className="mt-2 max-w-[38ch] text-[0.92rem] text-muted">
                      {item.description}
                    </span>
                  )}
                </button>

                <Link
                  to={item.to}
                  aria-label={`${item.cta} — ${item.title}`}
                  className={`grid h-10 w-10 shrink-0 place-items-center border font-label text-sm transition-colors ${
                    isSelected
                      ? 'border-ink bg-ink text-canvas'
                      : 'border-line text-muted hover:border-ink hover:text-ink'
                  }`}
                >
                  ↗
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default WorkbenchIndex;
