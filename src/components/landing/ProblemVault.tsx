import React, { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PROBLEMS } from '../../judge/data/problems';
import { PROBLEM_POINTS } from '../../lib/scoring';
import { PAGE_PATHS } from '../../lib/routes';
import { Flip, gsap } from '../../ui/gsap';

type FilterId = 'all' | 'easy' | 'medium' | 'hard';

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'all', label: 'All Problems' },
  { id: 'easy', label: 'Easy · 10 pts' },
  { id: 'medium', label: 'Medium · 25 pts' },
  { id: 'hard', label: 'Hard · 50 pts' },
];

const LEVEL = { easy: 1, medium: 2, hard: 3 } as const;

/**
 * High-contrast warm Paper editorial band for browsing the problem archive.
 * Mirrors the Press Proof rule: Paper for reading problem statements, Night for coding.
 * Uses GSAP Flip for fluid row transitions when filtering by difficulty.
 */
export const ProblemVault: React.FC = () => {
  const [filter, setFilter] = useState<FilterId>('all');
  const listRef = useRef<HTMLUListElement>(null);

  const featured = useMemo(() => {
    const base = filter === 'all' ? PROBLEMS : PROBLEMS.filter((p) => p.difficulty === filter);
    return base.slice(0, 7);
  }, [filter]);

  const selectFilter = (next: FilterId) => {
    if (next === filter) return;
    const list = listRef.current;
    if (!list) {
      setFilter(next);
      return;
    }

    const state = Flip.getState(list.querySelectorAll('[data-flip-id]'));
    setFilter(next);

    requestAnimationFrame(() => {
      Flip.from(state, {
        duration: 0.55,
        ease: 'pressProof',
        stagger: 0.03,
        absolute: false,
        onEnter: (els) =>
          gsap.fromTo(els, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.45, ease: 'pressProof' }),
        onLeave: (els) => gsap.to(els, { opacity: 0, duration: 0.2 }),
      });
    });
  };

  return (
    <section
      aria-labelledby="vault-heading"
      className="tone-paper relative border-y border-line bg-canvas text-ink"
    >
      <div className="container-shell grid gap-12 py-20 lg:grid-cols-12 lg:py-28">
        <div className="flex flex-col justify-between gap-8 lg:col-span-5">
          <div className="flex flex-col gap-5">
            <div className="label flex items-center gap-4">
              <span className="text-ink! tabular-nums">03</span>
              <span className="h-px w-10 bg-line" aria-hidden="true" />
              <span>Problem Archive</span>
            </div>

            <h2 id="vault-heading" className="display text-[clamp(2.4rem,4.6vw,4.1rem)] leading-[0.95]">
              Read on paper. Solve in the dark.
            </h2>

            <p className="max-w-[40ch] text-[1rem] text-muted">
              From A+B and binary search to dynamic programming and graph traversal—every problem ships with real stdin/stdout test harnesses, constraints, and progressive hints.
            </p>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter problems by difficulty">
              {FILTERS.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => selectFilter(f.id)}
                    aria-pressed={active}
                    className={`border px-3 py-1.5 font-label text-[0.65rem] uppercase tracking-[0.11em] transition-colors ${
                      active
                        ? 'border-ink bg-ink text-canvas'
                        : 'border-line text-muted hover:border-ink/40 hover:text-ink'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <Link to={PAGE_PATHS.code} className="btn btn-primary self-start">
              Browse all {PROBLEMS.length} problems →
            </Link>
          </div>
        </div>

        <div className="lg:col-span-6 lg:col-start-7">
          <div className="flex items-center justify-between border-b border-line pb-3 font-label text-[0.65rem] uppercase tracking-[0.12em] text-muted">
            <span>Code / Title</span>
            <span>Tier · Points</span>
          </div>

          <ul ref={listRef} className="divide-y divide-line border-b border-line">
            {featured.map((p) => (
              <li key={p.id} data-flip-id={p.id}>
                <Link
                  to={`${PAGE_PATHS.code}?problem=${p.id}`}
                  className="row-proof group grid grid-cols-[4.2rem_1fr_auto] items-baseline gap-4 py-4"
                >
                  <span className="font-label text-[0.7rem] tabular-nums text-muted">{p.code}</span>
                  <div className="min-w-0">
                    <span className="display block truncate text-[1.45rem] sm:text-[1.65rem]">{p.title}</span>
                    <span className="font-label text-[0.6rem] uppercase tracking-[0.1em] text-muted">
                      {p.tags.slice(0, 2).join(' · ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-label text-[0.68rem] uppercase tracking-[0.1em] text-ink tabular-nums">
                      +{PROBLEM_POINTS[p.difficulty]}
                    </span>
                    <span className="inline-flex gap-0.5" aria-hidden="true">
                      {[1, 2, 3].map((n) => (
                        <i
                          key={n}
                          className={`block h-1 w-2.5 ${n <= LEVEL[p.difficulty] ? 'bg-ink' : 'bg-line'}`}
                        />
                      ))}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
};

export default ProblemVault;
