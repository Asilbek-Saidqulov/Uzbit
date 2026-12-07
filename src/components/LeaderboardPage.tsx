import React, { useEffect, useState } from 'react';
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
import { RuleDraw } from '../ui/RuleDraw';
import { StatePanel } from './StatePanel';
import { CountUp } from './profile/CountUp';
import { TierEmblem } from './profile/TierEmblem';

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

const SKELETON_ROWS = 6;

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

  const renderViewerSummary = () => {
    if (!configured) return null;
    if (!user) {
      return (
        <div className="flex flex-col justify-between gap-4 border-t border-line py-5 md:border-l md:border-t-0 md:pl-8">
          <div className="flex flex-col gap-1.5">
            <span className="label">Your standing</span>
            <p className="text-[0.95rem] text-muted">
              Sign in and choose a username to appear in the public standings.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`${PAGE_PATHS.login}?next=${PAGE_PATHS.leaderboard}`} className="btn btn-secondary btn-sm">
              Log in
            </Link>
            <Link to={`${PAGE_PATHS.signup}?next=${PAGE_PATHS.leaderboard}`} className="btn btn-ghost btn-sm">
              Create account
            </Link>
          </div>
        </div>
      );
    }

    if (profileLoading && !profile) {
      return (
        <div className="flex items-center border-t border-line py-5 md:border-l md:border-t-0 md:pl-8">
          <p role="status" className="label">
            Loading your standing…
          </p>
        </div>
      );
    }

    if (profile && !profile.username) {
      const t = tierFor(profile.rating);
      return (
        <div className="flex flex-col justify-between gap-4 border-t border-line border-l-2 border-l-accent bg-ink/[0.025] py-5 pl-4 pr-2 md:border-t-0 md:pl-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <TierEmblem rating={profile.rating} cell={10} />
              <div className="flex flex-col gap-0.5">
                <span className="label !text-accent">Unlisted</span>
                <span className="text-[0.95rem] text-ink">{t.tier.name} · {profile.rating} rating · {profile.xp} XP</span>
              </div>
            </div>
            <Link to={PAGE_PATHS.dashboard} className="label link shrink-0 !text-ink">
              Choose username →
            </Link>
          </div>
        </div>
      );
    }

    if (profile?.username) {
      const entry: LeaderboardEntry | null = readyState?.viewerEntry ?? null;
      const shownRating = entry?.rating ?? profile.rating;
      const shownXp = entry?.xp ?? profile.xp;
      const shownTier = entry?.tier ?? tierFor(shownRating);
      return (
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line border-l-2 border-l-accent bg-ink/[0.025] py-5 pl-4 pr-2 md:border-t-0 md:pl-6">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex flex-col gap-1">
              <span className="label !text-accent">Your rank</span>
              <span className="num text-[2rem] leading-none text-ink">
                {entry ? formatRank(entry.rank) : state.status === 'loading' ? '…' : '—'}
              </span>
            </div>
            <TierEmblem rating={shownRating} cell={10} />
            <div className="min-w-0">
              <Link to={profilePath(profile.username)} className="display link block truncate text-[1.4rem] leading-tight text-ink">
                {profile.username}
              </Link>
              <span className="label block truncate">{shownTier.tier.name}</span>
            </div>
          </div>

          <div className="flex items-baseline gap-6 tabular-nums">
            <div className="flex flex-col items-end gap-1">
              <span className="label">Rating</span>
              <span className="num text-[1.7rem] leading-none text-ink">
                <CountUp value={shownRating} />
              </span>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className="label">XP</span>
              <span className="num text-[1.7rem] leading-none text-muted">
                <CountUp value={shownXp} />
              </span>
            </div>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="flex flex-col gap-10">
      {/* Period selector & sort metric */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line pb-1">
        <LayoutGroup id="leaderboard-period">
          <div role="group" aria-label="Leaderboard period" className="-mx-[0.7rem] flex flex-wrap items-center">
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
          <div role="group" aria-label="Sort standings by" className="-mx-[0.7rem] flex items-center">
            <span className="label mr-1 hidden sm:inline">Sort</span>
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

      {/* Unconfigured (local-only mode) */}
      {state.status === 'unconfigured' && (
        <StatePanel
          title="Standings are offline"
          body="Accounts are not switched on in this browser-only setup, so there is no shared leaderboard yet. Your own lessons and practice runs are saved locally."
          action={{ label: 'Go to dashboard', onClick: () => navigate(PAGE_PATHS.dashboard) }}
          secondary={{ label: 'Practice coding', onClick: () => navigate(PAGE_PATHS.code) }}
        />
      )}

      {/* Summary strip when backend is configured */}
      {configured && (
        <section
          aria-label="Leaderboard summary"
          className="grid border-y border-ink md:grid-cols-[16rem_1fr]"
        >
          <div className="flex flex-col justify-between gap-2 py-5 pr-6">
            <span className="label">All-time · by {sortLabel}</span>
            <div className="flex items-baseline gap-3">
              <span className="num text-[clamp(2.2rem,4vw,3.1rem)] leading-none">
                {totalCount === null ? (state.status === 'loading' ? '…' : '—') : <CountUp value={totalCount} />}
              </span>
              <span className="label">
                {totalCount === 1 ? 'Ranked learner' : 'Ranked learners'}
              </span>
            </div>
          </div>

          {renderViewerSummary()}
        </section>
      )}

      {/* Loading state */}
      {state.status === 'loading' && (
        <div className="flex flex-col gap-6">
          <StatePanel tone="loading" title="Loading standings" />
          <div aria-hidden="true" className="border-t border-line">
            {Array.from({ length: SKELETON_ROWS }, (_, idx) => (
              <div
                key={idx}
                className="grid grid-cols-[2.8rem_auto_1fr_auto] items-center gap-x-3 border-b border-line py-4 sm:grid-cols-[4.5rem_2.25rem_1fr_7.5rem_6rem_6rem] sm:gap-4"
              >
                <span className="h-3 w-8 bg-line-subtle" />
                <span className="h-7 w-7 bg-line-subtle" />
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
        <StatePanel
          tone="error"
          title="Could not load the leaderboard"
          body="Check your connection and try again."
          action={{ label: 'Try again', onClick: () => setAttempt((n) => n + 1) }}
        />
      )}

      {/* Empty state */}
      {state.status === 'ready' && state.entries.length === 0 && (
        <StatePanel
          title="No ranked learners yet"
          body="Choose a username on your dashboard and solve a verified coding problem to claim the first spot."
          action={{
            label: user ? 'Go to dashboard' : 'Create account',
            onClick: () => navigate(user ? PAGE_PATHS.dashboard : `${PAGE_PATHS.signup}?next=${PAGE_PATHS.leaderboard}`),
          }}
        />
      )}

      {/* Ruled editorial list */}
      {state.status === 'ready' && state.entries.length > 0 && (
        <Reveal as="section" aria-labelledby="standings-heading" className="flex flex-col gap-2">
          <h2 id="standings-heading" className="sr-only">
            All-time standings sorted by {sortLabel}
          </h2>

          <div
            aria-hidden="true"
            className="hidden items-center gap-4 pb-3 sm:grid sm:grid-cols-[4.5rem_2.25rem_minmax(0,1fr)_7.5rem_6rem_6rem]"
          >
            <span className="label">Rank</span>
            <span />
            <span className="label">Learner</span>
            <span className="label">Tier</span>
            <span className={`label text-right ${sortBy === 'xp' ? '!text-ink' : ''}`}>XP</span>
            <span className={`label text-right ${sortBy === 'rating' ? '!text-ink' : ''}`}>Rating</span>
          </div>
          <RuleDraw strong className="hidden sm:block" />

          <ul className="border-t border-line sm:border-t-0">
            {state.entries.map((entry) => {
              const isCurrentUser = Boolean(viewerUsername && entry.username === viewerUsername);
              const isPodium = entry.rank <= 3;
              return (
                <li
                  key={entry.username}
                  aria-current={isCurrentUser ? 'true' : undefined}
                  className={`row-proof grid grid-cols-[2.8rem_auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line py-4 pr-1 sm:grid-cols-[4.5rem_2.25rem_minmax(0,1fr)_7.5rem_6rem_6rem] sm:gap-4 sm:pr-2 ${
                    isCurrentUser ? 'border-l-2 border-l-accent bg-ink/[0.035] pl-3' : ''
                  }`}
                >
                  <span
                    className={`label !text-[0.75rem] tabular-nums ${
                      isCurrentUser || isPodium ? '!text-accent' : '!text-muted'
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
                    <span className="label mt-0.5 block truncate sm:hidden">{entry.tier.tier.name}</span>
                  </div>

                  <span className="label hidden truncate sm:block">{entry.tier.tier.name}</span>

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
        </Reveal>
      )}
    </div>
  );
};
