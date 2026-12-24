import { pointsFor } from '../../lib/scoring';
import React, { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { StatePanel } from '@/components/StatePanel.tsx';
import { StaticSquare, STATUS_LEVEL } from '@/components/progress/ProgressSquare.tsx';
import { Flip, gsap, useGSAP } from '@/ui/gsap';
import { TRANSITION_LAYOUT, statusVariants } from '@/ui/motion';
import { PAGE_PATHS } from '@/lib/routes';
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
  <span className="inline-flex gap-[3px]" aria-hidden="true">
    {[1, 2, 3].map((n) => (
      <i key={n} className={`block h-[3px] w-3 ${n <= level ? 'bg-ink' : 'bg-line'}`} />
    ))}
  </span>
);

/** The problem set as a ruled table: number, title, level, topics, status. */
export const ProblemList: React.FC<ProblemListProps> = ({ problems, attempts, recommendation, onOpen }) => {
  const statuses = useMemo(() => new Map(problems.map((p) => [p.id, problemStatus(p.id, attempts)])), [problems, attempts]);
  const solvedCount = useMemo(() => [...statuses.values()].filter((s) => s === 'solved').length, [statuses]);
  const [query, setQuery] = useState('');
  const [difficulty, setDifficulty] = useState<'all' | Difficulty>('all');
  const rowsRef = useRef<HTMLDivElement>(null);

  const totalPoints = useMemo(() => problems.reduce((acc, p) => acc + pointsFor(p.difficulty), 0), [problems]);
  const earnedPoints = useMemo(
    () => problems.reduce((acc, p) => acc + (statuses.get(p.id) === 'solved' ? pointsFor(p.difficulty) : 0), 0),
    [problems, statuses],
  );

  useGSAP(
    () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const rows = rowsRef.current?.querySelectorAll('[data-flip-id]');
      if (!rows?.length) return;
      gsap.from(rows, {
        y: 16,
        opacity: 0,
        duration: 0.55,
        stagger: 0.025,
        ease: 'pressProof',
        clearProps: 'transform,opacity',
      });
    },
    { scope: rowsRef },
  );

  const selectDifficulty = (next: 'all' | Difficulty) => {
    if (next === difficulty) return;
    const container = rowsRef.current;
    if (!container || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDifficulty(next);
      return;
    }
    const state = Flip.getState(container.querySelectorAll('[data-flip-id]'));
    setDifficulty(next);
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

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return problems.filter((p) => {
      if (difficulty !== 'all' && p.difficulty !== difficulty) return false;
      if (!q) return true;
      return p.title.toLowerCase().includes(q) || p.code.toLowerCase().includes(q) || p.tags.some((t) => t.includes(q));
    });
  }, [problems, query, difficulty]);

  return (
    <div className="flex flex-1 flex-col gap-8 overflow-y-auto p-6 sm:p-8">
      {/* Arena telemetry strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <span className="label text-ink!">
            Arena Archive · <span className="tabular-nums">{problems.length}</span> challenges
          </span>
          <span className="label tabular-nums">
            Earned <span className="text-ink!">{earnedPoints}</span> / {totalPoints} pts
          </span>
        </div>
        <Link to={PAGE_PATHS.leaderboard} className="label link text-accent!">
          Rated Standings &amp; Contests ↗
        </Link>
      </div>

      {recommendation && (
        <div className="flex flex-wrap items-end justify-between gap-4 border-y border-ink/40 py-5">
          <div className="flex flex-col gap-2">
            <span className="label">{recommendation.reason === 'resume' ? 'Pick up where you left off' : 'Recommended next'}</span>
            <span className="display text-[clamp(1.8rem,3vw,2.6rem)]">{recommendation.problem.title}</span>
          </div>
          <button type="button" onClick={() => onOpen(recommendation.problem)} className="btn btn-primary">
            {recommendation.reason === 'resume' ? 'Resume' : 'Start'}
            <span aria-hidden="true" className="btn-arrow">→</span>
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
        <label className="flex min-w-[220px] max-w-sm flex-1 flex-col gap-1">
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
          <div className="-mx-[0.7rem] flex" role="group" aria-label="Difficulty">
            {FILTERS.map((f) => {
              const active = difficulty === f;
              return (
                <button key={f} type="button" onClick={() => selectDifficulty(f)} aria-pressed={active} className="tab tab-motion">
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
          {solvedCount} of {problems.length} solved
        </span>
      </div>

      <div ref={rowsRef}>
        <div className="label hidden grid-cols-[4.5rem_minmax(0,1fr)_8rem_13rem_5.5rem] gap-4 border-b border-ink/40 pb-3 lg:grid" aria-hidden="true">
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
              className="row-proof group grid w-full cursor-pointer grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1 border-b border-line py-4 text-left lg:grid-cols-[4.5rem_minmax(0,1fr)_12rem_13rem_5.5rem] lg:items-center lg:gap-4"
            >
              <span className="label order-1 tabular-nums">#{p.code}</span>
              <span className="display order-3 col-span-2 text-[1.5rem] lg:order-2 lg:col-span-1">{p.title}</span>
              <span className="label order-4 col-span-2 flex items-center gap-3 lg:order-3 lg:col-span-1">
                {p.difficulty}
                <Meter level={LEVEL[p.difficulty]} />
                <span className="tabular-nums">{pointsFor(p.difficulty)} pts</span>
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
                  },
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
