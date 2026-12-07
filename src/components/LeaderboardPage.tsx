import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LayoutGroup, motion } from 'motion/react';
import { useAuth } from '../auth/AuthProvider';
import { useMyProfile } from '../lib/ProfileProvider';
import {
  formatRank,
  type LeaderboardEntry,
  type LeaderboardPeriod,
  type LeaderboardSort,
} from '../lib/profileTypes';
import { PAGE_PATHS, profilePath } from '../lib/routes';
import { tierFor } from '../lib/scoring';
import { fetchLeaderboard, type LeaderboardResult } from '../lib/sync/leaderboard';
import { TRANSITION_LAYOUT } from '../ui/motion';
import { Reveal } from '../ui/Reveal';
import { SplitReveal } from '../ui/SplitReveal';
import { StatePanel } from './StatePanel';
import { CountUp } from './profile/CountUp';
import { TierEmblem } from './profile/TierEmblem';
import { TierBar, TierMeter } from './profile/TierMeter';

const PERIODS: readonly { id: LeaderboardPeriod; label: string; enabled: boolean }[] = [
  { id: 'all_time', label: 'All-time', enabled: true },
  { id: 'monthly', label: 'Monthly', enabled: false },
  { id: 'weekly', label: 'Weekly', enabled: false },
  { id: 'daily', label: 'Daily', enabled: false },
];

const SORTS: readonly { id: LeaderboardSort; label: string }[] = [
  { id: 'rating', label: 'Rating' },
  { id: 'xp', label: 'XP' },
];

const SKELETON_ROWS = 5;

const slotNumber = (idx: number) => `0${idx + 1}`;

function gapToNextRank(
  entries: readonly LeaderboardEntry[],
  viewer: LeaderboardEntry,
  sortBy: LeaderboardSort
): string {
  if (viewer.rank <= 1) return 'Leading the all-time board';

  // Find the nearest entry strictly ahead of the viewer in the fetched list.
  let ahead: LeaderboardEntry | null = null;
  for (const e of entries) {
    if (e.rank < viewer.rank) ahead = e;
    else break;
  }

  if (ahead) {
    if (sortBy === 'xp') {
      const xpGap = ahead.xp - viewer.xp;
      if (xpGap > 0) return `${xpGap} XP behind ${formatRank(ahead.rank)} (${ahead.username})`;
      const rGap = ahead.rating - viewer.rating;
      if (rGap > 0) return `${rGap} rating behind ${formatRank(ahead.rank)} (${ahead.username})`;
    } else {
      const rGap = ahead.rating - viewer.rating;
      if (rGap > 0) return `${rGap} rating behind ${formatRank(ahead.rank)} (${ahead.username})`;
      const xpGap = ahead.xp - viewer.xp;
      if (xpGap > 0) return `${xpGap} XP behind ${formatRank(ahead.rank)} (${ahead.username})`;
    }
  }

  const t = tierFor(viewer.rating);
  return t.next ? `${t.toNext} rating to ${t.next.name}` : 'Top tier reached';
}

const PodiumCell: React.FC<{
  index: number;
  entry: LeaderboardEntry | undefined;
  sortBy: LeaderboardSort;
  isCurrentUser: boolean;
}> = ({ index, entry, sortBy, isCurrentUser }) => {
  const padClass = index === 0 ? 'lg:pr-8' : index === 1 ? 'lg:px-8' : 'lg:pl-8';
  const num = slotNumber(index);

  if (!entry) {
    return (
      <div className={`flex flex-col justify-between gap-6 py-7 ${padClass}`}>
        <div className="flex items-center justify-between gap-3">
          <span className="label tabular-nums">{num}</span>
        </div>
        <div className="flex flex-col gap-2">
          <p className="display text-[1.7rem] italic text-muted">Position open</p>
          <p className="text-[0.9rem] text-muted">Solve a verified problem to claim this spot.</p>
        </div>
        <div className="h-[3px] w-full bg-line-subtle" aria-hidden="true" />
      </div>
    );
  }

  return (
    <article
      aria-label={`Rank ${entry.rank}: ${entry.username}`}
      aria-current={isCurrentUser ? 'true' : undefined}
      className={`flex flex-col justify-between gap-6 py-7 ${padClass} ${
        isCurrentUser ? 'bg-ink/[0.025] px-4 lg:px-8' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-baseline gap-2.5">
          <span className={`label !text-[0.75rem] tabular-nums ${index === 0 || isCurrentUser ? '!text-accent' : '!text-ink'}`}>
            {num}
          </span>
          {isCurrentUser && <span className="label !text-accent">You</span>}
        </div>
        <TierEmblem rating={entry.rating} cell={10} />
      </div>

      <div className="min-w-0">
        <Link
          to={profilePath(entry.username)}
          className="display link block truncate text-[clamp(1.65rem,2.5vw,2.2rem)] leading-tight text-ink"
        >
          {entry.username}
        </Link>
        <p className="label mt-1.5 truncate tabular-nums">
          {entry.tier.tier.name} · {entry.solved} solved
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4 tabular-nums">
          <div className="flex flex-col gap-1.5">
            <span className="label">Rating</span>
            <span
              className={`num text-[clamp(2rem,3vw,2.7rem)] leading-none ${
                sortBy === 'rating' ? 'text-ink' : 'text-muted'
              }`}
            >
              <CountUp value={entry.rating} />
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="label">XP</span>
            <span
              className={`num text-[clamp(2rem,3vw,2.7rem)] leading-none ${
                sortBy === 'xp' ? 'text-ink' : 'text-muted'
              }`}
            >
              <CountUp value={entry.xp} />
            </span>
          </div>
        </div>
        <TierBar rating={entry.rating} className="!max-w-none" />
      </div>
    </article>
  );
};

export const LeaderboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, configured } = useAuth();
  const { profile, loading: profileLoading } = useMyProfile();

  const [period] = useState<LeaderboardPeriod>('all_time');
  const [sortBy, setSortBy] = useState<LeaderboardSort>('rating');
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LeaderboardResult | { status: 'loading' }>(() =>
    configured ? { status: 'loading' } : { status: 'unconfigured' }
  );

  const viewerUsername = profile?.username ?? null;

  useEffect(() => {
    if (!configured) {
      setState({ status: 'unconfigured' });
      return;
    }
    let active = true;
    setState({ status: 'loading' });
    fetchLeaderboard({ sortBy, viewerUsername }).then((result) => {
      if (active) setState(result);
    });
    return () => {
      active = false;
    };
  }, [configured, sortBy, viewerUsername, attempt]);

  const sortLabel = sortBy === 'xp' ? 'XP' : 'Rating';
  const readyState = state.status === 'ready' ? state : null;
  const totalCount = readyState?.totalCount ?? null;

  const podiumEntries = useMemo(() => (readyState ? readyState.entries.slice(0, 3) : []), [readyState]);
  const restEntries = useMemo(() => (readyState ? readyState.entries.slice(3) : []), [readyState]);

  const renderPersonalRail = () => {
    if (!user) {
      return (
        <div className="flex flex-col gap-5 border-t border-ink pt-6">
          <span className="label">Your standing</span>
          <h2 className="display text-[1.9rem] leading-tight">Join the board</h2>
          <p className="text-[0.95rem] leading-relaxed text-muted">
            Create a free account, choose a public handle, and submit verified solutions to appear in the standings.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Link to={`${PAGE_PATHS.signup}?next=${PAGE_PATHS.leaderboard}`} className="btn btn-primary btn-sm">
              Create account
            </Link>
            <Link to={`${PAGE_PATHS.login}?next=${PAGE_PATHS.leaderboard}`} className="btn btn-ghost btn-sm">
              Log in
            </Link>
          </div>
        </div>
      );
    }

    if (profileLoading && !profile) {
      return (
        <div className="flex flex-col gap-3 border-t border-ink pt-6">
          <span className="label">Your standing</span>
          <p role="status" className="text-muted">
            Loading your standing…
          </p>
        </div>
      );
    }

    if (profile && !profile.username) {
      return (
        <div className="flex flex-col gap-5 border-t border-ink pt-6">
          <span className="label !text-accent">Unlisted</span>
          <div className="flex items-center gap-4">
            <TierEmblem rating={profile.rating} cell={12} />
            <div className="flex flex-col gap-1">
              <span className="display text-[1.6rem] leading-none">No handle yet</span>
              <span className="label tabular-nums">
                {profile.rating} rating · {profile.xp} XP
              </span>
            </div>
          </div>
          <TierMeter rating={profile.rating} />
          <p className="text-[0.9rem] text-muted">
            Choose a username on your dashboard to appear on the public leaderboard.
          </p>
          <Link to={PAGE_PATHS.dashboard} className="btn btn-secondary btn-sm self-start">
            Choose username
          </Link>
        </div>
      );
    }

    if (profile?.username) {
      const entry = readyState?.viewerEntry ?? null;
      const shownRating = entry?.rating ?? profile.rating;
      const shownXp = entry?.xp ?? profile.xp;
      const gapLine = entry && readyState ? gapToNextRank(readyState.entries, entry, sortBy) : null;

      return (
        <div className="flex flex-col gap-6 border-t border-ink pt-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-2">
              <span className="label !text-accent">Your rank</span>
              <span className="num text-[clamp(2.8rem,4.5vw,3.8rem)] leading-none text-ink">
                {entry ? formatRank(entry.rank) : '—'}
              </span>
            </div>
            <TierEmblem rating={shownRating} cell={12} className="mt-1" />
          </div>

          <div className="min-w-0">
            <Link to={profilePath(profile.username)} className="display link block truncate text-[1.6rem] leading-tight text-ink">
              {profile.username}
            </Link>
          </div>

          <TierMeter rating={shownRating} />

          <div className="grid grid-cols-2 gap-4 border-t border-line pt-4 tabular-nums">
            <div className="flex flex-col gap-1">
              <span className="label">Rating</span>
              <span className="num text-[1.8rem] leading-none text-ink">
                <CountUp value={shownRating} />
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="label">XP</span>
              <span className="num text-[1.8rem] leading-none text-muted">
                <CountUp value={shownXp} />
              </span>
            </div>
          </div>

          {gapLine && (
            <p className="border-t border-line pt-4 text-[0.9rem] text-muted tabular-nums">{gapLine}</p>
          )}
        </div>
      );
    }

    return null;
  };

  return (
    <div className="flex flex-col gap-12">
      {/* 12-column editorial masthead with single-rule discipline */}
      <header className="grid items-end gap-8 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-7">
          <p className="label enter" style={{ '--i': 0 } as React.CSSProperties}>
            Standings
          </p>
          <SplitReveal as="h1" text="Leaderboard" className="display block text-[clamp(2.6rem,6vw,5rem)]" />
          <p className="enter max-w-[54ch] text-muted tabular-nums" style={{ '--i': 3 } as React.CSSProperties}>
            All-time rankings from server-verified coding solves and completed lessons
            {totalCount !== null ? ` · ${totalCount} ranked ${totalCount === 1 ? 'learner' : 'learners'}.` : '.'}
          </p>
        </div>

        <div
          className="enter flex min-w-0 flex-col items-start gap-1.5 lg:col-span-5 lg:items-end"
          style={{ '--i': 4 } as React.CSSProperties}
        >
          <LayoutGroup id="leaderboard-period">
            <div
              role="group"
              aria-label="Leaderboard period"
              className="-mx-[0.7rem] flex flex-wrap items-center lg:ml-0 lg:-mr-[0.7rem] lg:justify-end"
            >
              {PERIODS.map((p) => {
                const active = p.enabled && period === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={!p.enabled}
                    aria-disabled={!p.enabled ? 'true' : undefined}
                    aria-pressed={p.enabled ? active : undefined}
                    title={!p.enabled ? `${p.label} standings are coming soon` : undefined}
                    className={`tab tab-motion ${!p.enabled ? '!cursor-not-allowed opacity-45 hover:!text-muted' : ''}`}
                  >
                    <span>{p.label}</span>
                    {!p.enabled && <span className="text-[0.55rem] tracking-[0.08em] text-muted">Soon</span>}
                    {active && (
                      <motion.span
                        layoutId="leaderboard-period-rule"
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

          <LayoutGroup id="leaderboard-sort">
            <div
              role="group"
              aria-label="Sort standings by"
              className="-mx-[0.7rem] flex flex-wrap items-center lg:ml-0 lg:-mr-[0.7rem] lg:justify-end"
            >
              <span className="label mr-1 pl-[0.7rem] lg:pl-0">Sort</span>
              {SORTS.map((s) => {
                const active = sortBy === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSortBy(s.id)}
                    aria-pressed={active}
                    disabled={!configured}
                    className={`tab tab-motion ${!configured ? '!cursor-not-allowed opacity-45' : ''}`}
                  >
                    {s.label}
                    {active && (
                      <motion.span
                        layoutId="leaderboard-sort-rule"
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
        </div>
      </header>

      {/* Unconfigured (local-only mode) */}
      {state.status === 'unconfigured' && (
        <div className="border-t border-ink pt-10">
          <StatePanel
            title="Standings are offline"
            body="Accounts are not switched on in this browser-only setup, so there is no shared leaderboard yet. Your own lessons and practice runs are saved locally."
            action={{ label: 'Go to dashboard', onClick: () => navigate(PAGE_PATHS.dashboard) }}
            secondary={{ label: 'Practice coding', onClick: () => navigate(PAGE_PATHS.code) }}
          />
        </div>
      )}

      {/* Loading state */}
      {state.status === 'loading' && (
        <div className="flex flex-col gap-10">
          <div
            aria-hidden="true"
            className="grid border-y border-ink divide-y divide-line lg:grid-cols-3 lg:divide-x lg:divide-y-0"
          >
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className={`flex flex-col gap-6 py-7 ${idx === 0 ? 'lg:pr-8' : idx === 1 ? 'lg:px-8' : 'lg:pl-8'}`}
              >
                <div className="flex items-center justify-between">
                  <span className="h-3 w-6 bg-line-subtle" />
                  <span className="h-8 w-8 bg-line-subtle" />
                </div>
                <span className="h-7 w-36 bg-line-subtle" />
                <div className="grid grid-cols-2 gap-4">
                  <span className="h-10 w-16 bg-line-subtle" />
                  <span className="h-10 w-16 bg-line-subtle" />
                </div>
                <span className="h-[3px] w-full bg-line-subtle" />
              </div>
            ))}
          </div>

          <StatePanel tone="loading" title="Loading standings" />

          <div aria-hidden="true" className="border-t border-line">
            {Array.from({ length: SKELETON_ROWS }, (_, idx) => (
              <div
                key={idx}
                className="grid grid-cols-[2.6rem_auto_1fr_auto] items-center gap-x-3 border-b border-line py-4 sm:grid-cols-[3.5rem_2rem_1fr_8.5rem_4.5rem_5rem] sm:gap-4"
              >
                <span className="h-3 w-7 bg-line-subtle" />
                <span className="h-6 w-6 bg-line-subtle" />
                <span className="h-4 w-32 bg-line-subtle" />
                <span className="hidden h-3 w-20 bg-line-subtle sm:block" />
                <span className="hidden h-3 w-10 justify-self-end bg-line-subtle sm:block" />
                <span className="h-5 w-12 justify-self-end bg-line-subtle" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Error state */}
      {state.status === 'error' && (
        <div className="border-t border-ink pt-10">
          <StatePanel
            tone="error"
            title="Could not load the leaderboard"
            body="Check your connection and try again."
            action={{ label: 'Try again', onClick: () => setAttempt((n) => n + 1) }}
          />
        </div>
      )}

      {/* Empty state */}
      {state.status === 'ready' && state.entries.length === 0 && (
        <div className="border-t border-ink pt-10">
          <StatePanel
            title="No ranked learners yet"
            body="Choose a username on your dashboard and solve a verified coding problem to claim the first spot."
            action={{
              label: user ? 'Go to dashboard' : 'Create account',
              onClick: () => navigate(user ? PAGE_PATHS.dashboard : `${PAGE_PATHS.signup}?next=${PAGE_PATHS.leaderboard}`),
            }}
          />
        </div>
      )}

      {/* Populated Broadsheet: 3-col Podium + 4/8 Asymmetric Lower Grid */}
      {state.status === 'ready' && state.entries.length > 0 && (
        <>
          <section
            aria-label="Top three learners"
            className="snow-ledge grid border-y border-ink divide-y divide-line lg:grid-cols-3 lg:divide-x lg:divide-y-0"
          >
            {[0, 1, 2].map((idx) => {
              const entry = podiumEntries[idx];
              const isCurrentUser = Boolean(entry && viewerUsername && entry.username === viewerUsername);
              return <PodiumCell key={idx} index={idx} entry={entry} sortBy={sortBy} isCurrentUser={isCurrentUser} />;
            })}
          </section>

          <div className="grid gap-12 lg:grid-cols-12 lg:gap-0">
            <aside aria-label="Personal standing" className="lg:col-span-4 lg:pr-10">
              {renderPersonalRail()}
            </aside>

            <Reveal as="section" aria-labelledby="standings-heading" className="flex flex-col gap-2 lg:col-span-8 lg:border-l lg:border-line lg:pl-10">
              <div className="flex items-baseline justify-between gap-4 border-b border-ink pb-3">
                <h2 id="standings-heading" className="display text-[1.75rem]">
                  {restEntries.length > 0 ? 'Full standings' : 'More positions'}
                </h2>
                <span className="label tabular-nums">
                  {restEntries.length > 0
                    ? `Ranks #04–${formatRank(restEntries[restEntries.length - 1].rank)}`
                    : `Sorted by ${sortLabel}`}
                </span>
              </div>

              {restEntries.length === 0 ? (
                <div className="flex flex-col gap-4 py-6">
                  <p className="max-w-[48ch] text-muted">
                    Only {state.entries.length} {state.entries.length === 1 ? 'learner has' : 'learners have'} claimed a public handle so far. Ranks #04 and beyond will appear here as more learners join.
                  </p>
                  <Link to={PAGE_PATHS.code} className="label link self-start !text-ink">
                    Solve a coding problem →
                  </Link>
                </div>
              ) : (
                <>
                  <div
                    aria-hidden="true"
                    className="hidden items-center gap-4 border-b border-line py-2.5 sm:grid sm:grid-cols-[3.5rem_2rem_minmax(0,1fr)_8.5rem_4.5rem_5rem]"
                  >
                    <span className="label">Rank</span>
                    <span />
                    <span className="label">Learner</span>
                    <span className="label">Tier</span>
                    <span className={`label text-right ${sortBy === 'xp' ? '!text-ink' : ''}`}>XP</span>
                    <span className={`label text-right ${sortBy === 'rating' ? '!text-ink' : ''}`}>Rating</span>
                  </div>

                  <ul className="group/list">
                    {restEntries.map((entry) => {
                      const isCurrentUser = Boolean(viewerUsername && entry.username === viewerUsername);
                      return (
                        <li
                          key={entry.username}
                          aria-current={isCurrentUser ? 'true' : undefined}
                          className={`row-proof grid grid-cols-[2.6rem_auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line py-4 pr-1 motion-safe:transition-opacity motion-safe:duration-300 motion-safe:group-hover/list:opacity-45 motion-safe:hover:!opacity-100 motion-safe:focus-within:!opacity-100 sm:grid-cols-[3.5rem_2rem_minmax(0,1fr)_8.5rem_4.5rem_5rem] sm:gap-4 sm:pr-2 ${
                            isCurrentUser ? 'border-l-2 border-l-accent bg-ink/[0.035] pl-3' : ''
                          }`}
                        >
                          <span
                            className={`label !text-[0.75rem] tabular-nums ${
                              isCurrentUser ? '!text-accent' : '!text-muted'
                            }`}
                          >
                            {formatRank(entry.rank)}
                          </span>

                          <TierEmblem rating={entry.rating} cell={8} />

                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2">
                              <Link
                                to={profilePath(entry.username)}
                                className="display link truncate text-[1.25rem] leading-tight text-ink sm:text-[1.35rem]"
                              >
                                {entry.username}
                              </Link>
                              {isCurrentUser && <span className="label shrink-0 !text-accent">You</span>}
                            </div>
                            <span className="label mt-0.5 block truncate tabular-nums sm:hidden">
                              {entry.tier.tier.name} · {entry.solved} solved
                            </span>
                          </div>

                          <div className="hidden min-w-0 flex-col gap-1.5 sm:flex">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="label truncate !text-ink">{entry.tier.tier.name}</span>
                              <span className="label shrink-0 tabular-nums">{entry.solved}</span>
                            </div>
                            <TierBar rating={entry.rating} className="!h-[2px] !max-w-none" />
                          </div>

                          <span
                            className={`label hidden text-right !text-[0.75rem] tabular-nums sm:block ${
                              sortBy === 'xp' ? '!text-ink' : '!text-muted'
                            }`}
                          >
                            {entry.xp}
                          </span>

                          <div className="text-right tabular-nums sm:hidden">
                            <span className="num block text-[1.35rem] leading-none text-ink">
                              {sortBy === 'xp' ? entry.xp : entry.rating}
                            </span>
                            <span className="label mt-1 block">
                              {sortBy === 'xp' ? `${entry.rating} rtg` : `${entry.xp} xp`}
                            </span>
                          </div>

                          <span
                            className={`hidden text-right num text-[1.5rem] leading-none sm:block ${
                              sortBy === 'rating' ? 'text-ink' : 'text-muted'
                            }`}
                          >
                            {entry.rating}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </Reveal>
          </div>
        </>
      )}
    </div>
  );
};
