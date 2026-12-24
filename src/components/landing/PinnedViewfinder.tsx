import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LANGUAGE_META } from '../../judge/types';
import { PAGE_PATHS } from '../../lib/routes';
import { gsap, ScrollTrigger, useGSAP } from '../../ui/gsap';
import { ArenaDuel } from './ArenaDuel';

interface ChapterSpec {
  id: string;
  index: string;
  title: string;
  subtitle: string;
  metric: string;
}

const CHAPTERS: readonly ChapterSpec[] = [
  {
    id: 'workers',
    index: '01 / 04',
    title: 'Zero-Wait Runtimes',
    subtitle: 'Python, JavaScript, and TypeScript boot in isolated browser workers under 5ms; C++17 and Rust compile through the live judge proxy.',
    metric: '5 Runtimes · Browser + Judge0',
  },
  {
    id: 'duel',
    index: '02 / 04',
    title: 'Milliseconds Decide',
    subtitle: 'Compare O(n²) brute-force timeouts against optimal O(n) execution across escalating stress checkpoints.',
    metric: '1.4 ms Accepted vs >1000 ms TLE',
  },
  {
    id: 'trace',
    index: '03 / 04',
    title: 'Exact-Spot Diagnostics',
    subtitle: 'Every compiler warning and runtime traceback links directly back to its line and column in CodeMirror.',
    metric: 'Line + Column Cursor Jump',
  },
  {
    id: 'contests',
    index: '04 / 04',
    title: 'Built for Rated Rounds',
    subtitle: 'Penalty-capped scoring, verified server verdicts, and an upcoming weekly contest calendar.',
    metric: 'Newcomer → Master Ladder',
  },
];

/**
 * Scroll-pinned Viewfinder chapter inspired by editorial showcase choreography.
 * On wide viewports, entering the track opens a clip-path aperture to full bleed,
 * pins the stage, and scrubs horizontally through the 4 coding engine pillars.
 */
export const PinnedViewfinder: React.FC = () => {
  const trackRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add('(min-width: 1024px) and (prefers-reduced-motion: no-preference)', () => {
        const track = trackRef.current;
        const frame = frameRef.current;
        const rail = railRef.current;
        if (!track || !frame || !rail) return;

        // 1. Expand clip-path aperture as the viewfinder enters the viewport
        gsap.fromTo(
          frame,
          { clipPath: 'inset(0px 5.5% 0px 5.5%)' },
          {
            clipPath: 'inset(0px 0% 0px 0%)',
            ease: 'none',
            scrollTrigger: {
              trigger: track,
              start: 'top 85%',
              end: 'top top',
              scrub: 0.5,
            },
          },
        );

        // 2. Pin the full-bleed viewfinder and scrub through the 4 chapters
        gsap.to(rail, {
          xPercent: -75,
          ease: 'none',
          scrollTrigger: {
            trigger: track,
            start: 'top top',
            end: 'bottom bottom',
            pin: frame,
            scrub: 0.75,
            anticipatePin: 1,
            onUpdate: (self) => {
              const idx = Math.min(CHAPTERS.length - 1, Math.floor(self.progress * CHAPTERS.length));
              setActiveIdx((prev) => (prev === idx ? prev : idx));
            },
          },
        });
      });

      return () => mm.revert();
    },
    { scope: trackRef },
  );

  const scrollToChapter = (idx: number) => {
    const clamped = Math.max(0, Math.min(CHAPTERS.length - 1, idx));
    setActiveIdx(clamped);
    const track = trackRef.current;
    if (!track || window.innerWidth < 1024) return;
    const rect = track.getBoundingClientRect();
    const top = window.scrollY + rect.top;
    const travel = track.offsetHeight - window.innerHeight;
    const targetY = top + (travel * clamped) / Math.max(1, CHAPTERS.length - 1);
    window.scrollTo({ top: targetY, behavior: 'smooth' });
  };

  return (
    <section aria-label="Coding engine chapters" className="relative bg-canvas">
      <div ref={trackRef} className="relative lg:h-[300svh]">
        <div
          ref={frameRef}
          className="relative flex flex-col justify-between overflow-hidden border-y border-line bg-[#0C0B0A] lg:h-[100svh]"
        >
          {/* Top Viewfinder Chrome (clears the floating pill header when pinned) */}
          <div className="relative z-20 border-b border-line bg-[#0C0B0A]/90 px-4 pb-3.5 pt-4 sm:px-8 lg:pt-20">
            <div className="container-shell flex flex-wrap items-center justify-between gap-4 !px-0">
              <div className="flex items-center gap-4">
                <span className="label text-ink!">01 / The Engine</span>
                <span className="h-3 w-px bg-line" aria-hidden="true" />
                <span className="font-label text-[0.65rem] uppercase tracking-[0.12em] text-accent tabular-nums">
                  {CHAPTERS[activeIdx].index} — {CHAPTERS[activeIdx].title}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <Link to={PAGE_PATHS.code} className="btn btn-primary btn-sm">
                  Open Coding Arena →
                </Link>
              </div>
            </div>
          </div>

          {/* Horizontal Pinned Rail (desktop) / Vertical Stack (mobile) */}
          <div className="relative flex-1 overflow-hidden">
            <div ref={railRef} className="flex flex-col lg:h-full lg:w-[400%] lg:flex-row">
              {/* Chapter 1: 5 Runtimes */}
              <div className="flex w-full shrink-0 items-center border-b border-line p-6 sm:p-10 lg:h-full lg:w-1/4 lg:border-b-0 lg:border-r">
                <div className="container-shell grid gap-10 lg:grid-cols-12">
                  <div className="flex flex-col justify-center gap-6 lg:col-span-6">
                    <span className="label text-accent">01 / Five Real Runtimes</span>
                    <h2 className="display text-[clamp(2.4rem,4.5vw,4rem)] leading-[0.95]">
                      Zero setup. Real compilation.
                    </h2>
                    <p className="max-w-[44ch] text-[1rem] text-muted">
                      {CHAPTERS[0].subtitle}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {Object.values(LANGUAGE_META).map((lang) => (
                        <span
                          key={lang.label}
                          className="border border-line px-3 py-1.5 font-label text-[0.65rem] uppercase tracking-[0.12em] text-ink"
                        >
                          {lang.label}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4 lg:col-span-5 lg:col-start-8">
                    {[
                      ['< 5 ms', 'JS / TS Worker Boot'],
                      ['Pyodide', 'In-Browser Python 3'],
                      ['C++17 / Rust', 'Server Judge Proxy'],
                      ['100%', 'Deterministic Stdout'],
                    ].map(([val, lbl]) => (
                      <div key={lbl} className="flex flex-col justify-between border border-line bg-panel p-5">
                        <span className="num text-[clamp(1.6rem,2.5vw,2.2rem)] text-ink">{val}</span>
                        <span className="mt-4 font-label text-[0.625rem] uppercase tracking-[0.12em] text-muted">{lbl}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Chapter 2: Live Arena Duel */}
              <div className="flex w-full shrink-0 items-center overflow-y-auto border-b border-line px-2 sm:px-6 lg:h-full lg:w-1/4 lg:border-b-0 lg:border-r lg:px-8">
                <div className="container-shell w-full !px-0">
                  <ArenaDuel />
                </div>
              </div>

              {/* Chapter 3: Diagnostic Jump */}
              <div className="flex w-full shrink-0 items-center border-b border-line p-6 sm:p-10 lg:h-full lg:w-1/4 lg:border-b-0 lg:border-r">
                <div className="container-shell grid items-center gap-10 lg:grid-cols-12">
                  <div className="flex flex-col gap-6 lg:col-span-5">
                    <span className="label text-accent">03 / Diagnostic Precision</span>
                    <h2 className="display text-[clamp(2.4rem,4.5vw,4rem)] leading-[0.95]">
                      Read errors like a senior engineer.
                    </h2>
                    <p className="max-w-[42ch] text-[1rem] text-muted">
                      No vague red banners. Every compiler error and Python traceback preserves exact stream order and jumps the CodeMirror cursor straight to the offending token.
                    </p>
                    <Link to={`${PAGE_PATHS.code}?problem=binary-search`} className="btn btn-secondary self-start">
                      Inspect Binary Search →
                    </Link>
                  </div>
                  <div className="border border-line bg-panel p-6 font-mono text-[13px] leading-[1.7] lg:col-span-6 lg:col-start-7">
                    <div className="mb-3 flex items-center justify-between border-b border-line pb-2 font-label text-[0.625rem] uppercase tracking-[0.12em] text-muted">
                      <span>Terminal → Editor Link</span>
                      <span className="text-accent">Line 14 · Col 22</span>
                    </div>
                    <p className="text-muted">rustc 1.78 · cargo-free single-file harness</p>
                    <p className="mt-2 text-accent">error[E0308]: mismatched types</p>
                    <p className="text-ink">  --&gt; solution.rs:14:22</p>
                    <p className="text-muted">   |</p>
                    <p className="text-ink">14 |     return mid;</p>
                    <p className="text-accent">   |            ^^^ expected `isize`, found `usize`</p>
                    <p className="mt-3 border-t border-line pt-3 font-label text-[0.65rem] uppercase tracking-[0.1em] text-muted">
                      Click any diagnostic line in Uzbit to focus the exact offset.
                    </p>
                  </div>
                </div>
              </div>

              {/* Chapter 4: Contest Architecture Preview */}
              <div className="flex w-full shrink-0 items-center p-6 sm:p-10 lg:h-full lg:w-1/4">
                <div className="container-shell grid items-center gap-10 lg:grid-cols-12">
                  <div className="flex flex-col gap-6 lg:col-span-6">
                    <span className="label text-accent">04 / Contest Ready</span>
                    <h2 className="display text-[clamp(2.4rem,4.5vw,4rem)] leading-[0.95]">
                      Built to scale with live rounds.
                    </h2>
                    <p className="max-w-[44ch] text-[1rem] text-muted">
                      {CHAPTERS[3].subtitle} Scroll right into the live contest countdown and rating tier progression below.
                    </p>
                    <div className="flex gap-3">
                      <Link to={PAGE_PATHS.leaderboard} className="btn btn-primary">
                        View Standings
                      </Link>
                      <Link to={PAGE_PATHS.code} className="btn btn-secondary">
                        Solve Problems
                      </Link>
                    </div>
                  </div>
                  <div className="grid gap-4 lg:col-span-5 lg:col-start-8">
                    {CHAPTERS.map((ch, idx) => (
                      <div key={ch.id} className="flex items-baseline justify-between border-b border-line pb-3">
                        <span className="font-label text-[0.68rem] text-accent tabular-nums">{ch.index}</span>
                        <span className="display text-[1.25rem] text-ink">{ch.title}</span>
                        <span className="font-label text-[0.6rem] uppercase tracking-[0.1em] text-muted">
                          {idx === 3 ? 'Up Next' : 'Verified'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Chapter Strip & Controls (desktop) */}
          <div className="relative z-20 hidden border-t border-line bg-[#0C0B0A]/92 px-8 py-3.5 lg:block">
            <div className="container-shell flex items-center justify-between gap-6 !px-0">
              <p className="font-label text-[0.65rem] uppercase tracking-[0.12em] text-muted">
                {CHAPTERS[activeIdx].metric}
              </p>

              <div className="flex items-center gap-2">
                {CHAPTERS.map((ch, idx) => {
                  const active = idx === activeIdx;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => scrollToChapter(idx)}
                      className={`border px-3 py-1.5 font-label text-[0.625rem] uppercase tracking-[0.12em] transition-colors ${
                        active
                          ? 'border-accent bg-accent text-accent-ink'
                          : 'border-line text-muted hover:border-ink/40 hover:text-ink'
                      }`}
                    >
                      {ch.index.slice(0, 2)} · {ch.title}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous chapter"
                  onClick={() => scrollToChapter(activeIdx - 1)}
                  disabled={activeIdx === 0}
                  className="grid h-8 w-8 place-items-center border border-line font-label text-xs text-ink transition-colors hover:border-ink disabled:opacity-30"
                >
                  ←
                </button>
                <button
                  type="button"
                  aria-label="Next chapter"
                  onClick={() => scrollToChapter(activeIdx + 1)}
                  disabled={activeIdx === CHAPTERS.length - 1}
                  className="grid h-8 w-8 place-items-center border border-accent bg-accent font-label text-xs text-accent-ink transition-opacity disabled:opacity-30"
                >
                  →
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default PinnedViewfinder;
