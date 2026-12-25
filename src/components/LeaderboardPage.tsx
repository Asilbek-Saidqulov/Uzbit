import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { TIERS, tierFor } from '../lib/scoring';
import { fetchLeaderboard, type LeaderboardResult } from '../lib/sync/leaderboard';
import { TRANSITION_LAYOUT } from '../ui/motion';
import { gsap, useGSAP } from '../ui/gsap';
import { PageBanner } from '../ui/PageBanner';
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

/** Visual differentiation for #01 across leaderboard periods: vermilion, ochre, or monochrome ink. */
const LEADER_PERIOD_ACCENT: Record<LeaderboardPeriod, { plaque: string; text: string }> = {
  all_time: { plaque: 'border-accent !text-accent', text: '!text-accent' },
  monthly: { plaque: 'border-highlight !text-highlight', text: '!text-highlight' },
  weekly: { plaque: 'border-ink !text-ink', text: '!text-ink' },
  daily: { plaque: 'border-ink !text-ink', text: '!text-ink' },
};

const PODIUM_SLOTS: readonly {
  slot: 1 | 2 | 3;
  title: string;
  frame: string;
  orderClass: string;
  heightClass: string;
  frameBoxClass: string;
  avatarBoxClass: string;
  monogramClass: string;
  usernameClass: string;
  numClass: string;
  emblemCell: number;
}[] = [
    {
      slot: 1,
      title: 'Leader',
      frame: '/frames/rank-1.png',
      orderClass: 'order-1 lg:order-2',
      heightClass: 'lg:min-h-[320px]',
      frameBoxClass: 'h-32 w-32 sm:h-36 sm:w-36',
      avatarBoxClass: 'h-[52%] w-[52%] -translate-y-[1%]',
      monogramClass: 'text-[2.5rem] sm:text-[2.9rem]',
      usernameClass: 'text-[1.95rem] sm:text-[2.25rem]',
      numClass: 'text-[clamp(2.1rem,3.1vw,2.75rem)]',
      emblemCell: 10,
    },
    {
      slot: 2,
      title: 'Second',
      frame: '/frames/rank-2.png',
      orderClass: 'order-2 lg:order-1',
      heightClass: 'lg:min-h-[280px]',
      frameBoxClass: 'h-28 w-28 sm:h-32 sm:w-32',
      avatarBoxClass: 'h-[54%] w-[54%] -translate-y-[1%]',
      monogramClass: 'text-[2rem] sm:text-[2.3rem]',
      usernameClass: 'text-[1.6rem] sm:text-[1.85rem]',
      numClass: 'text-[clamp(1.85rem,2.6vw,2.25rem)]',
      emblemCell: 9,
    },
    {
      slot: 3,
      title: 'Third',
      frame: '/frames/rank-3.png',
      orderClass: 'order-3 lg:order-3',
      heightClass: 'lg:min-h-[248px]',
      frameBoxClass: 'h-24 w-24 sm:h-28 sm:w-28',
      avatarBoxClass: 'h-[56%] w-[56%]',
      monogramClass: 'text-[1.7rem] sm:text-[1.95rem]',
      usernameClass: 'text-[1.45rem] sm:text-[1.65rem]',
      numClass: 'text-[clamp(1.7rem,2.3vw,2.05rem)]',
      emblemCell: 8,
    },
  ];

const SKELETON_ROWS = 5;

function gapToLeaderNote(
  leader: LeaderboardEntry | undefined,
  entry: LeaderboardEntry,
  sortBy: LeaderboardSort
): string | null {
  if (!leader || entry.rank <= 1) return null;
  if (sortBy === 'xp') {
    const xpGap = leader.xp - entry.xp;
    if (xpGap > 0) return `${xpGap} XP behind #01`;
    const rGap = leader.rating - entry.rating;
    if (rGap > 0) return `${rGap} rating behind #01`;
    return 'Tied with #01';
  }
  const rGap = leader.rating - entry.rating;
  if (rGap > 0) return `${rGap} rating behind #01`;
  const xpGap = leader.xp - entry.xp;
  if (xpGap > 0) return `${xpGap} XP behind #01`;
  return 'Tied with #01';
}

function gapToNextRank(
  entries: readonly LeaderboardEntry[],
  viewer: LeaderboardEntry,
  sortBy: LeaderboardSort
): string {
  if (viewer.rank <= 1) return 'Leading the all-time board';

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
  leader: LeaderboardEntry | undefined;
  period: LeaderboardPeriod;
  sortBy: LeaderboardSort;
  isCurrentUser: boolean;
  onHoverUser: (username: string | null) => void;
}> = ({ index, entry, leader, period, sortBy, isCurrentUser, onHoverUser }) => {
  const cfg = PODIUM_SLOTS[index];
  const isLeader = cfg.slot === 1;
  const periodStyle = LEADER_PERIOD_ACCENT[period];
  const padClass = isLeader ? 'bg-panel/50 px-5 sm:px-6 lg:px-7' : 'px-2 sm:px-4 lg:px-7';

  if (!entry) {
    return (
      <div className={`flex flex-col justify-between gap-5 py-7 ${cfg.orderClass} ${cfg.heightClass} ${padClass}`}>
        <div className="flex items-center justify-between">
          <span className="label tabular-nums">#{cfg.slot} · {cfg.title}</span>
        </div>
        <div className="flex flex-col gap-2 py-4">
          <p className="display text-[1.6rem] italic text-muted">Position open</p>
          <p className="text-[0.9rem] text-muted">Solve a verified problem to claim this spot.</p>
        </div>
        <div className="h-0.75 w-full bg-line-subtle" aria-hidden="true" />
      </div>
    );
  }

  const plaqueLabel = isCurrentUser
    ? `#${cfg.slot} · ${cfg.title} · You`
    : `#${cfg.slot} · ${cfg.title}`;

  const plaqueClass = isLeader
    ? periodStyle.plaque
    : isCurrentUser
      ? 'border-accent !text-accent'
      : 'border-line !text-ink';

  const gapNote = !isLeader ? gapToLeaderNote(leader, entry, sortBy) : null;
  const monogram = entry.username.charAt(0).toUpperCase();

  return (
    <article
      aria-label={`Rank ${entry.rank}: ${entry.username}`}
      aria-current={isCurrentUser ? 'true' : undefined}
      onMouseEnter={() => onHoverUser(entry.username)}
      onMouseLeave={() => onHoverUser(null)}
      onFocus={() => onHoverUser(entry.username)}
      onBlur={() => onHoverUser(null)}
      className={`group/podium flex flex-col justify-between gap-6 py-7 motion-safe:transition-colors motion-safe:duration-300 ${cfg.orderClass} ${cfg.heightClass} ${padClass} ${!isLeader && isCurrentUser ? 'bg-ink/2.5' : ''
        }`}
    >
      {/* Centered avatar crest frame with bottom-center rank plaque */}
      <div className="flex flex-col items-center gap-4">
        <div className={`relative flex shrink-0 items-center justify-center ${cfg.frameBoxClass}`}>
          <div
            aria-hidden="true"
            className={`absolute flex items-center justify-center rounded-full border border-line bg-canvas ${cfg.avatarBoxClass}`}
          >
            <span className={`display select-none leading-none text-ink ${cfg.monogramClass}`}>
              {monogram}
            </span>
          </div>
          <img
            src={cfg.frame}
            alt=""
            aria-hidden="true"
            className="pointer-events-none relative z-10 h-full w-full select-none object-contain motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-(--ease) motion-safe:group-hover/podium:scale-[1.03]"
          />
          <span
            className={`label absolute -bottom-2 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap border bg-canvas px-2 py-0.5 text-[0.6rem]! tabular-nums ${plaqueClass}`}
          >
            {plaqueLabel}
          </span>
        </div>
      </div>

      {/* Identity + tier emblem */}
      <div className="flex items-end justify-between gap-3 pt-1">
        <div className="min-w-0">
          <Link
            to={profilePath(entry.username)}
            className={`display link block truncate leading-tight text-ink ${cfg.usernameClass}`}
          >
            {entry.username}
          </Link>
          <p className="label mt-1.5 truncate tabular-nums">
            {entry.tier.tier.name} · {entry.solved} solved
          </p>
          {gapNote && (
            <p className="label mt-1 truncate text-[0.6rem]! tabular-nums">{gapNote}</p>
          )}
        </div>
        <TierEmblem rating={entry.rating} cell={cfg.emblemCell} className="mb-1" />
      </div>

      {/* Rating, XP, and Tier progress */}
      <div className="flex flex-col gap-3.5">
        <div className="grid grid-cols-2 gap-4 tabular-nums">
          <div className="flex flex-col gap-1">
            <span className="label">Rating</span>
            <span
              className={`num leading-none ${cfg.numClass} ${sortBy === 'rating' ? 'text-ink' : 'text-muted'
                }`}
            >
              <CountUp value={entry.rating} />
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="label">XP</span>
            <span
              className={`num leading-none ${cfg.numClass} ${sortBy === 'xp' ? 'text-ink' : 'text-muted'
                }`}
            >
              <CountUp value={entry.xp} />
            </span>
          </div>
        </div>
        <TierBar rating={entry.rating} className="max-w-none!" />
      </div>
    </article>
  );
};

const TierLadder: React.FC<{ rating: number }> = ({ rating }) => {
  const progress = tierFor(rating);
  return (
    <div className="flex flex-col gap-5 border-t border-ink pt-6">
      <div className="flex items-baseline justify-between gap-3">
        <span className="label">Tier ladder</span>
        <span className="label text-accent!">{progress.tier.name}</span>
      </div>

      <p className="text-[0.95rem] text-muted tabular-nums">
        {progress.next
          ? `${progress.toNext} rating to reach ${progress.next.name}.`
          : 'Top tier reached.'}
      </p>

      <ol className="border-t border-line">
        {TIERS.map((tier) => {
          const active = tier.name === progress.tier.name;
          const reached = rating >= tier.min;
          return (
            <li
              key={tier.name}
              aria-current={active ? 'step' : undefined}
              className={`flex items-center justify-between gap-3 border-b border-line py-3 ${active ? 'border-l-2 border-l-accent bg-ink/3 pl-3 pr-1' : ''
                }`}
            >
              <div className="flex items-center gap-3">
                <TierEmblem rating={tier.min} cell={5} />
                <span className={`text-[0.95rem] ${active ? 'font-medium text-ink' : reached ? 'text-ink' : 'text-muted'}`}>
                  {tier.name}
                </span>
                {active && <span className="label text-accent!">You</span>}
              </div>
              <span className="label tabular-nums">{tier.min}+</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
};

export const LeaderboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, configured } = useAuth();
  const { profile, loading: profileLoading } = useMyProfile();

  const [period] = useState<LeaderboardPeriod>('all_time');
  const [sortBy, setSortBy] = useState<LeaderboardSort>('rating');
  const [attempt, setAttempt] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedUser, setHighlightedUser] = useState<string | null>(null);
  const [hoveredPodiumUser, setHoveredPodiumUser] = useState<string | null>(null);
  const rowRefs = useRef<Map<string, HTMLLIElement>>(new Map());
  const podiumRef = useRef<HTMLElement>(null);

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
  const fullBoardUnderTen = Boolean(readyState && readyState.totalCount < 10);
  const baseListEntries = useMemo(() => {
    if (!readyState) return [];
    return fullBoardUnderTen ? readyState.entries : readyState.entries.slice(3);
  }, [readyState, fullBoardUnderTen]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredEntries = useMemo(() => {
    if (!normalizedQuery) return baseListEntries;
    return baseListEntries.filter((entry) => entry.username.toLowerCase().includes(normalizedQuery));
  }, [baseListEntries, normalizedQuery]);

  const podiumHoverInList = Boolean(
    hoveredPodiumUser && filteredEntries.some((entry) => entry.username === hoveredPodiumUser)
  );

  const viewerOnPodium = Boolean(
    viewerUsername && podiumEntries.some((entry) => entry.username === viewerUsername)
  );
  const viewerEntry = readyState?.viewerEntry ?? null;
  const canJumpToMe = Boolean(
    viewerUsername &&
    viewerEntry &&
    viewerEntry.rank >= 4 &&
    baseListEntries.some((entry) => entry.username === viewerUsername)
  );

  useEffect(() => {
    if (!highlightedUser) return;
    const id = window.setTimeout(() => setHighlightedUser(null), 1800);
    return () => window.clearTimeout(id);
  }, [highlightedUser]);

  const jumpToViewer = () => {
    if (!viewerUsername) return;
    if (searchQuery) setSearchQuery('');
    requestAnimationFrame(() => {
      const el = rowRefs.current.get(viewerUsername);
      if (!el) return;
      const reduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      setHighlightedUser(viewerUsername);
    });
  };

  useGSAP(
    () => {
      if (state.status !== 'ready' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const slots = podiumRef.current?.querySelectorAll('article');
      if (!slots?.length) return;
      gsap.from(slots, {
        y: 24,
        duration: 0.75,
        stagger: 0.08,
        ease: 'pressProof',
        clearProps: 'transform',
      });
    },
    { scope: podiumRef, dependencies: [state.status, sortBy] },
  );

  const renderLeftRail = () => {
    if (viewerOnPodium && viewerUsername) {
      const podiumMatch = podiumEntries.find((e) => e.username === viewerUsername);
      const shownRating = podiumMatch?.rating ?? profile?.rating ?? 0;
      return <TierLadder rating={shownRating} />;
    }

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
          <span className="label text-accent!">Unlisted</span>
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
      const shownRating = viewerEntry?.rating ?? profile.rating;
      const shownXp = viewerEntry?.xp ?? profile.xp;
      const gapLine = viewerEntry && readyState ? gapToNextRank(readyState.entries, viewerEntry, sortBy) : null;

      return (
        <div className="flex flex-col gap-6 border-t border-ink pt-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-2">
              <span className="label text-accent!">Your rank</span>
              <span className="num text-[clamp(2.8rem,4.5vw,3.8rem)] leading-none text-ink">
                {viewerEntry ? formatRank(viewerEntry.rank) : '—'}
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
    <div className="flex flex-col">
      {/* Full-Bleed Obsidian Standings & Contest Stage */}
      <PageBanner
        plate="prism"
        horizon
        kicker="Standings"
        title="Leaderboard"
        lead={
          <>
            All-time rankings from server-verified coding solves and completed lessons
            {totalCount !== null ? ` · ${totalCount} ranked ${totalCount === 1 ? 'learner' : 'learners'}.` : '.'}
          </>
        }
        aside={
          <div className="flex flex-col gap-5 border border-line bg-slate-950/85 p-6">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <span className="label flex items-center gap-2 text-accent!">
                <span className="h-1.5 w-1.5 bg-accent" aria-hidden="true" />
                Upcoming · Uzbit Open #01
              </span>
              <span className="font-label text-[0.625rem] uppercase tracking-[0.12em] text-muted">
                120 min · 5 Problems
              </span>
            </div>
            <p className="text-[0.95rem] text-muted">
              Verified contest rounds feed straight into your global rating ladder. Solve fast and minimize wrong-answer penalties.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="font-label text-[0.625rem] uppercase tracking-widest text-ink/80">
                Easy +10 · Medium +25 · Hard +50
              </span>
              <Link to={PAGE_PATHS.code} className="btn btn-primary btn-sm">
                Warm up in Arena →
              </Link>
            </div>
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-4">
            <LayoutGroup id="leaderboard-period">
              <div
                role="group"
                aria-label="Leaderboard period"
                className="mx-[-0.7rem] flex flex-wrap items-center"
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
                      className={`tab tab-motion ${!p.enabled ? 'cursor-not-allowed! opacity-45 hover:text-muted!' : ''}`}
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
                className="mx-[-0.7rem] flex flex-wrap items-center"
              >
                <span className="label mr-1 pl-[0.7rem]">Sort</span>
                {SORTS.map((s) => {
                  const active = sortBy === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSortBy(s.id)}
                      aria-pressed={active}
                      disabled={!configured}
                      className={`tab tab-motion ${!configured ? 'cursor-not-allowed! opacity-45' : ''}`}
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
        }
      />

      <div className="container-shell flex flex-col gap-12 py-12">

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
              className="grid border-y border-ink divide-y divide-line lg:grid-cols-3 lg:items-end lg:divide-x lg:divide-y-0"
            >
              {PODIUM_SLOTS.map((cfg) => (
                <div
                  key={cfg.slot}
                  className={`flex flex-col justify-between gap-6 py-7 ${cfg.orderClass} ${cfg.heightClass} ${cfg.slot === 1 ? 'bg-panel/50 px-5 sm:px-6 lg:px-7' : 'px-2 sm:px-4 lg:px-7'
                    }`}
                >
                  <div className="mx-auto h-28 w-28 rounded-full bg-line-subtle" />
                  <span className="h-6 w-36 bg-line-subtle" />
                  <div className="grid grid-cols-2 gap-4">
                    <span className="h-10 w-16 bg-line-subtle" />
                    <span className="h-10 w-16 bg-line-subtle" />
                  </div>
                  <span className="h-0.75 w-full bg-line-subtle" />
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

        {/* Populated Broadsheet: Stepped 2 — 1 — 3 Podium + 4/8 Lower Grid */}
        {state.status === 'ready' && state.entries.length > 0 && (
          <>
            <section
              ref={podiumRef}
              aria-label="Top three learners"
              className="snow-ledge grid border-y border-ink divide-y divide-line lg:grid-cols-3 lg:items-end lg:divide-x lg:divide-y-0"
            >
              {[0, 1, 2].map((idx) => {
                const entry = podiumEntries[idx];
                const isCurrentUser = Boolean(entry && viewerUsername && entry.username === viewerUsername);
                return (
                  <PodiumCell
                    key={idx}
                    index={idx}
                    entry={entry}
                    leader={podiumEntries[0]}
                    period={period}
                    sortBy={sortBy}
                    isCurrentUser={isCurrentUser}
                    onHoverUser={setHoveredPodiumUser}
                  />
                );
              })}
            </section>

            <div className="grid gap-12 lg:grid-cols-12 lg:gap-0">
              <aside
                aria-label={viewerOnPodium ? 'Tier ladder' : 'Personal standing'}
                className="lg:col-span-4 lg:pr-10"
              >
                {renderLeftRail()}
              </aside>

              <Reveal
                as="section"
                aria-labelledby="standings-heading"
                className="flex flex-col gap-3 lg:col-span-8 lg:border-l lg:border-line lg:pl-10"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-ink pb-3">
                  <h2 id="standings-heading" className="display text-[1.75rem]">
                    Full standings
                  </h2>
                  <div className="flex items-center gap-4">
                    {canJumpToMe && (
                      <button type="button" onClick={jumpToViewer} className="label link cursor-pointer text-accent!">
                        Jump to me
                      </button>
                    )}
                    <span className="label tabular-nums">
                      {fullBoardUnderTen
                        ? `Ranks #01–${formatRank(baseListEntries[baseListEntries.length - 1].rank)}`
                        : `Ranks #04–${formatRank(baseListEntries[baseListEntries.length - 1].rank)}`}
                      {' · '}
                      {sortLabel}
                    </span>
                  </div>
                </div>

                {state.entries.length > 5 && (
                  <div className="flex items-center gap-3 pb-1">
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter by username…"
                      aria-label="Filter standings by username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className="field w-full max-w-xs text-[0.9rem]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="label link cursor-pointer shrink-0 text-muted! hover:text-ink!"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}

                {filteredEntries.length === 0 ? (
                  <div className="flex flex-col gap-3 py-6">
                    <p className="text-muted">No learners match “{searchQuery.trim()}”.</p>
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="label link self-start cursor-pointer text-ink!"
                    >
                      Clear filter
                    </button>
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
                      <span className={`label text-right ${sortBy === 'xp' ? 'text-ink!' : ''}`}>XP</span>
                      <span className={`label text-right ${sortBy === 'rating' ? 'text-ink!' : ''}`}>Rating</span>
                    </div>

                    <ul className="group/list">
                      {filteredEntries.map((entry) => {
                        const isCurrentUser = Boolean(viewerUsername && entry.username === viewerUsername);
                        const isJumped = highlightedUser === entry.username;
                        const isPodiumHovered = Boolean(hoveredPodiumUser && entry.username === hoveredPodiumUser);
                        const dimForPodiumHover = podiumHoverInList && !isPodiumHovered;
                        return (
                          <li
                            key={entry.username}
                            ref={(el) => {
                              if (el) rowRefs.current.set(entry.username, el);
                              else rowRefs.current.delete(entry.username);
                            }}
                            aria-current={isCurrentUser ? 'true' : undefined}
                            className={`row-proof grid grid-cols-[2.6rem_auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line py-4 pr-1 motion-safe:transition-[opacity,background-color,padding-left] motion-safe:duration-300 motion-safe:group-hover/list:opacity-45 motion-safe:hover:opacity-100! motion-safe:focus-within:opacity-100! sm:grid-cols-[3.5rem_2rem_minmax(0,1fr)_8.5rem_4.5rem_5rem] sm:gap-4 sm:pr-2 ${dimForPodiumHover ? 'motion-safe:opacity-45' : ''
                              } ${isJumped
                                ? 'border-l-2 border-l-accent bg-accent-subtle/40 pl-3'
                                : isPodiumHovered
                                  ? 'border-l-2 border-l-accent bg-ink/4.5 pl-3 opacity-100!'
                                  : isCurrentUser
                                    ? 'border-l-2 border-l-accent bg-ink/[0.035] pl-3'
                                    : ''
                              }`}
                          >
                            <span
                              className={`label text-[0.75rem]! tabular-nums ${isCurrentUser || isPodiumHovered ? 'text-accent!' : 'text-muted!'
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
                                {isCurrentUser && <span className="label shrink-0 text-accent!">You</span>}
                              </div>
                              <span className="label mt-0.5 block truncate tabular-nums sm:hidden">
                                {entry.tier.tier.name} · {entry.solved} solved
                              </span>
                            </div>

                            <div className="hidden min-w-0 flex-col gap-1.5 sm:flex">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="label truncate text-ink!">{entry.tier.tier.name}</span>
                                <span className="label shrink-0 tabular-nums">{entry.solved}</span>
                              </div>
                              <TierBar rating={entry.rating} className="h-0.5! max-w-none!" />
                            </div>

                            <span
                              className={`label hidden text-right text-[0.75rem]! tabular-nums sm:block ${sortBy === 'xp' ? 'text-ink!' : 'text-muted!'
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
                              className={`hidden text-right num text-[1.5rem] leading-none sm:block ${sortBy === 'rating' ? 'text-ink' : 'text-muted'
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
    </div>
  );
};
