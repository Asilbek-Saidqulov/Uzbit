import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ALL_LESSONS } from '../data/mathLessons';
import { PROBLEMS } from '../judge/data/problems';
import { lessonPath, PAGE_PATHS } from '../lib/routes';
import type { Tone } from '../lib/tone';
import { gsap } from './gsap';

interface IndexEntry {
  id: string;
  group: 'Pages' | 'Coding Problems' | 'Lessons' | 'Surface';
  title: string;
  meta: string;
  action: () => void;
}

interface CommandIndexProps {
  open: boolean;
  onClose: () => void;
  tone: Tone;
  onToggleTone: (next: Tone) => void;
}

/**
 * Press Proof global command index (`⌘K` / `/` or masthead Index trigger).
 * Jumps cleanly across pages, coding challenges, lessons, and Paper/Night surface.
 */
export const CommandIndex: React.FC<CommandIndexProps> = ({ open, onClose, tone, onToggleTone }) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const entries: IndexEntry[] = useMemo(() => {
    const go = (path: string) => () => {
      onClose();
      navigate(path);
    };

    const pages: IndexEntry[] = [
      { id: 'pg-code', group: 'Pages', title: 'Coding Arena', meta: 'Solve & run in 5 languages', action: go(PAGE_PATHS.code) },
      { id: 'pg-board', group: 'Pages', title: 'Standings & Contests', meta: 'Rated ladder & rounds', action: go(PAGE_PATHS.leaderboard) },
      { id: 'pg-dash', group: 'Pages', title: 'Dashboard', meta: 'Progress, rating & activity', action: go(PAGE_PATHS.dashboard) },
      { id: 'pg-learn', group: 'Pages', title: 'Learning Paths', meta: 'Interactive math & CS notes', action: go(PAGE_PATHS.curriculum) },
      { id: 'pg-formulas', group: 'Pages', title: 'Formula Library', meta: 'Equations & algorithms', action: go(PAGE_PATHS.reference) },
      { id: 'pg-graph', group: 'Pages', title: 'Function Grapher', meta: 'Interactive curve plotter', action: go(PAGE_PATHS.graphing) },
      { id: 'pg-geo', group: 'Pages', title: '3D Geometry', meta: 'Solids & calculations', action: go(PAGE_PATHS.geometry) },
      { id: 'pg-home', group: 'Pages', title: 'Home', meta: 'Overview', action: go(PAGE_PATHS.overview) },
    ];

    const problems: IndexEntry[] = PROBLEMS.map((p) => ({
      id: `prob-${p.id}`,
      group: 'Coding Problems',
      title: p.title,
      meta: `#${p.code} · ${p.difficulty}`,
      action: go(`${PAGE_PATHS.code}?problem=${p.id}`),
    }));

    const lessons: IndexEntry[] = ALL_LESSONS.map((l) => ({
      id: `les-${l.id}`,
      group: 'Lessons',
      title: l.title,
      meta: `${l.minutes} min`,
      action: go(lessonPath(l.trackId, l.slug)),
    }));

    const surface: IndexEntry[] = [
      {
        id: 'tone-switch',
        group: 'Surface',
        title: tone === 'paper' ? 'Switch reading surface to Night' : 'Switch reading surface to Paper',
        meta: `Currently ${tone}`,
        action: () => {
          onToggleTone(tone === 'paper' ? 'night' : 'paper');
          onClose();
        },
      },
    ];

    return [...pages, ...problems, ...lessons, ...surface];
  }, [navigate, onClose, tone, onToggleTone]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 14);
    return entries
      .filter((e) => e.title.toLowerCase().includes(q) || e.meta.toLowerCase().includes(q) || e.group.toLowerCase().includes(q))
      .slice(0, 14);
  }, [entries, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    requestAnimationFrame(() => inputRef.current?.focus());

    const panel = panelRef.current;
    if (panel && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.fromTo(
        panel,
        { y: 18, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.32, ease: 'pressProof', clearProps: 'transform,opacity' },
      );
    }
  }, [open]);

  if (!open) return null;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter' && results[activeIdx]) {
      e.preventDefault();
      results[activeIdx].action();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Site command index"
      onKeyDown={onKeyDown}
      className="tone-night fixed inset-0 z-110 flex items-start justify-center bg-slate-950/80 px-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={panelRef} className="w-full max-w-2xl border border-ink/30 bg-slate-950 text-[#F4F3EF]">
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <span className="font-label text-[0.65rem] uppercase tracking-[0.14em] text-accent">Index</span>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a problem, lesson, instrument, or page…"
            aria-label="Search site index"
            className="w-full bg-transparent font-sans text-[1rem] text-ink placeholder:text-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="font-label text-[0.625rem] uppercase tracking-[0.12em] text-muted hover:text-ink"
          >
            Esc
          </button>
        </div>

        <ul className="max-h-[55vh] overflow-y-auto divide-y divide-line">
          {results.length === 0 ? (
            <li className="px-5 py-8 text-center text-[0.95rem] text-muted">No matching routes or problems.</li>
          ) : (
            results.map((item, idx) => {
              const selected = idx === activeIdx;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={item.action}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className={`flex w-full items-baseline justify-between gap-4 px-5 py-3.5 text-left transition-colors ${selected ? 'bg-accent text-accent-ink' : 'hover:bg-panel'
                      }`}
                  >
                    <div className="min-w-0">
                      <span className="display block truncate text-[1.25rem]">{item.title}</span>
                      <span
                        className={`font-label text-[0.6rem] uppercase tracking-[0.12em] ${selected ? 'text-accent-ink/80' : 'text-muted'
                          }`}
                      >
                        {item.group}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-label text-[0.65rem] uppercase tracking-widest ${selected ? 'text-accent-ink' : 'text-muted'
                        }`}
                    >
                      {item.meta}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>

        <div className="flex items-center justify-between border-t border-line bg-panel/60 px-5 py-2.5 font-label text-[0.6rem] uppercase tracking-[0.12em] text-muted">
          <span>↑↓ Navigate · Enter Open</span>
          <span>Ctrl/⌘ K or /</span>
        </div>
      </div>
    </div>
  );
};

export default CommandIndex;
