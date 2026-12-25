import React, { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { StatePanel } from '@/components/StatePanel.tsx';
import { StaticSquare, STATUS_LEVEL } from '@/components/progress/ProgressSquare.tsx';
import { TierEmblem } from '@/components/profile/TierEmblem';
import { PageBanner } from '@/ui/PageBanner';
import { Flip, gsap, useGSAP } from '@/ui/gsap';
import { TRANSITION_LAYOUT, statusVariants } from '@/ui/motion';
import { PAGE_PATHS } from '@/lib/routes';
import { pointsFor, tierFor } from '../../lib/scoring';
import type { Attempt } from '../storage';
import { problemStatus, type Recommendation } from '../recommend';
import type { Difficulty, JudgeProblem, Language } from '../types';
import { LANGUAGE_META } from '../types';

interface ProblemListProps {
  problems: JudgeProblem[];
  attempts: Attempt[];
  recommendation: Recommendation | null;
  onOpen: (problem: JudgeProblem) => void;
}

const LEVEL: Record<Difficulty, 1 | 2 | 3> = { easy: 1, medium: 2, hard: 3 };
const FILTERS: ('all' | Difficulty)[] = ['all', 'easy', 'medium', 'hard'];
const STATUS_WORD = { todo: '', tried: 'Tried', solved: 'Solved' } as const;

const Meter: React.FC<{ level: 1 | 2 | 3 }> = ({ level }) => (
  <span className="inline-flex gap-0.75" aria-hidden="true">
    {[1, 2, 3].map((n) => (
      <i key={n} className={`block h-0.75 w-3 ${n <= level ? 'bg-ink' : 'bg-line'}`} />
    ))}
  </span>
);

/**
 * Flagship Coding Arena & Problem Catalog.
 * Opens with a full-bleed Obsidian Monolith hero + live Arena card + contest strip,
 * followed by a GSAP Flip-animated topic and difficulty problem matrix.
 */
export const ProblemList: React.FC<ProblemListProps> = ({ problems, attempts, recommendation, onOpen }) => {
  const statuses = useMemo(() => new Map(problems.map((p) => [p.id, problemStatus(p.id, attempts)])), [problems, attempts]);
  const solvedCount = useMemo(() => [...statuses.values()].filter((s) => s === 'solved').length, [statuses]);
  const [query, setQuery] = useState('');
  const [difficulty, setDifficulty] = useState<'all' | Difficulty>('all');
  const [topic, setTopic] = useState<string>('all');
  const rowsRef = useRef<HTMLDivElement>(null);

  const totalPoints = useMemo(() => problems.reduce((acc, p) => acc + pointsFor(p.difficulty), 0), [problems]);
  const earnedPoints = useMemo(
    () => problems.reduce((acc, p) => acc + (statuses.get(p.id) === 'solved' ? pointsFor(p.difficulty) : 0), 0),
    [problems, statuses],
  );
  const currentTier = useMemo(() => tierFor(earnedPoints), [earnedPoints]);

  const topics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of problems) {
      for (const t of p.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return ['all', ...[...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([t]) => t)];
  }, [problems]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return problems.filter((p) => {
      if (difficulty !== 'all' && p.difficulty !== difficulty) return false;
      if (topic !== 'all' && !p.tags.includes(topic)) return false;
      if (!q) return true;
      return p.title.toLowerCase().includes(q) || p.code.toLowerCase().includes(q) || p.tags.some((t) => t.toLowerCase().includes(q));
    });
  }, [problems, query, difficulty, topic]);

  useGSAP(
    () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const rows = rowsRef.current?.querySelectorAll('[data-flip-id]');
      if (!rows?.length) return;
      gsap.from(rows, {
        y: 16,
        duration: 0.55,
        stagger: 0.025,
        ease: 'pressProof',
        clearProps: 'transform',
      });
    },
    { scope: rowsRef },
  );

  const runFlipFilter = (apply: () => void) => {
    const container = rowsRef.current;
    if (!container || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      apply();
      return;
    }
    const state = Flip.getState(container.querySelectorAll('[data-flip-id]'));
    apply();
    requestAnimationFrame(() => {
      Flip.from(state, {
        duration: 0.45,
        ease: 'pressProof',
        stagger: 0.02,
        onEnter: (els) => gsap.fromTo(els, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.35, ease: 'pressProof' }),
        onLeave: (els) => gsap.to(els, { opacity: 0, duration: 0.15 }),
      });
    });
  };

  return (
    <div className="flex flex-1 flex-col bg-canvas text-ink">
      {/* Full-bleed Arena Hero */}
      <PageBanner
        plate="monolith"
        compact
        kicker="04 / Competitive Coding Arena"
        title="Coding practice"
        lead={
          <>
            Execute across 5 runtimes with real stdin/stdout test suites, exact line-column diagnostics, and verified rating points.
          </>
        }
        aside={
          <div className="border border-line bg-slate-950/85 p-6">
            <div className="flex items-start justify-between gap-4 border-b border-line pb-4">
              <div>
                <span className="label text-accent">
                  {recommendation?.reason === 'resume' ? 'Pick up where you left off' : 'Recommended next'}
                </span>
                <p className="display mt-2 text-[clamp(1.6rem,2.6vw,2.2rem)] leading-tight text-ink">
                  {recommendation ? recommendation.problem.title : 'All challenges solved'}
                </p>
              </div>
              <TierEmblem rating={earnedPoints} cell={10} />
            </div>

            <div className="my-4 grid grid-cols-3 gap-3 tabular-nums">
              <div>
                <span className="label block">Solved</span>
                <span className="num text-[1.4rem] text-ink">{solvedCount}/{problems.length}</span>
              </div>
              <div>
                <span className="label block">Points</span>
                <span className="num text-[1.4rem] text-ink">{earnedPoints}/{totalPoints}</span>
              </div>
              <div>
                <span className="label block">Tier</span>
                <span className="display text-[1.35rem] leading-none text-accent">{currentTier.tier.name}</span>
              </div>
            </div>

            {recommendation && (
              <button
                type="button"
                onClick={() => onOpen(recommendation.problem)}
                className="btn btn-primary w-full justify-between"
              >
                <span>{recommendation.reason === 'resume' ? 'Resume' : 'Start'} #{recommendation.problem.code}</span>
                <span aria-hidden="true" className="btn-arrow">→</span>
              </button>
            )}
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <span className="label text-accent">Upcoming · Uzbit Open #01</span>
              <span className="font-label text-[0.625rem] uppercase tracking-[0.12em] text-muted">
                120 min · 5 Problems · {Object.values(LANGUAGE_META).map((l) => l.label).join(' · ')}
              </span>
            </div>
            <Link to={PAGE_PATHS.leaderboard} className="label link text-ink!">
              Rated Standings &amp; Contests ↗
            </Link>
          </div>
        }
      />

      {/* Filter & Ruled Catalog */}
      <div className="container-shell flex flex-1 flex-col gap-8 py-12">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
          <label className="flex min-w-55 max-w-sm flex-1 flex-col gap-1">
            <span className="label">Search</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Title, code or topic"
              aria-label="Search problems"
              className="field w-full"
            />
          </label>
          <LayoutGroup id="jw-difficulty-tabs">
            <div className="mx-[-0.7rem] flex" role="group" aria-label="Difficulty">
              {FILTERS.map((f) => {
                const active = difficulty === f;
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => runFlipFilter(() => setDifficulty(f))}
                    aria-pressed={active}
                    className="tab tab-motion"
                  >
                    {f}
                    {active && (
                      <motion.span
                        layoutId="jw-difficulty-rule"
                        aria-hidden="true"
                        transition={TRANSITION_LAYOUT}
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-ink"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
          <span className="label ml-auto tabular-nums">
            {visible.length} of {problems.length} shown
          </span>
        </div>

        {/* Topic pill matrix */}
        <div className="flex flex-wrap gap-1.5 border-b border-line pb-5" role="group" aria-label="Filter by topic">
          {topics.map((t) => {
            const active = topic === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => runFlipFilter(() => setTopic(t))}
                aria-pressed={active}
                className={`border px-3 py-1.5 font-label text-[0.625rem] uppercase tracking-[0.11em] transition-colors ${active
                  ? 'border-accent bg-accent text-accent-ink'
                  : 'border-line text-muted hover:border-ink/40 hover:text-ink'
                  }`}
              >
                {t === 'all' ? 'All topics' : t}
              </button>
            );
          })}
        </div>

        <div ref={rowsRef}>
          <div className="label hidden grid-cols-[4.5rem_minmax(0,1fr)_12rem_13rem_6.5rem] gap-4 border-b border-ink/40 pb-3 lg:grid" aria-hidden="true">
            <span>No.</span>
            <span>Problem</span>
            <span>Level</span>
            <span>Topics</span>
            <span className="text-right">Status</span>
          </div>

          {visible.map((p) => {
            const status = statuses.get(p.id) ?? 'todo';
            return (
              <button
                key={p.id}
                data-flip-id={p.id}
                type="button"
                onClick={() => onOpen(p)}
                className="row-proof group grid w-full cursor-pointer grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1 border-b border-line py-4 text-left lg:grid-cols-[4.5rem_minmax(0,1fr)_12rem_13rem_6.5rem] lg:items-center lg:gap-4"
              >
                <span className="label order-1 tabular-nums">#{p.code}</span>
                <span className="display order-3 col-span-2 text-[1.5rem] lg:order-2 lg:col-span-1">{p.title}</span>
                <span className="label order-4 col-span-2 flex items-center gap-3 lg:order-3 lg:col-span-1">
                  {p.difficulty}
                  <Meter level={LEVEL[p.difficulty]} />
                  <span className="tabular-nums">+{pointsFor(p.difficulty)}</span>
                </span>
                <span className="order-5 col-span-2 text-[0.82rem] text-muted lg:order-4 lg:col-span-1">
                  {p.tags.slice(0, 3).join(' / ')}
                  <span className="sr-only">. </span>
                  <span className="label ml-3 hidden normal-case tracking-normal xl:inline">
                    {p.languages.map((l: Language) => LANGUAGE_META[l].label).join(' · ')}
                  </span>
                </span>
                <span className="label order-2 flex items-center justify-end gap-2 lg:order-5">
                  {STATUS_WORD[status]}
                  <StaticSquare size="sm" tone="success" level={STATUS_LEVEL[status]} />
                </span>
              </button>
            );
          })}

          <AnimatePresence>
            {visible.length === 0 && (
              <motion.div
                key="empty-problems"
                variants={statusVariants}
                initial="initial"
                animate="enter"
                exit="exit"
                className="pt-8"
              >
                <StatePanel
                  title="No problems match these filters"
                  body="Try another difficulty, or search by a topic such as sorting or recursion."
                  action={{
                    label: 'Clear filters',
                    onClick: () => {
                      setQuery('');
                      setDifficulty('all');
                      setTopic('all');
                    },
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
