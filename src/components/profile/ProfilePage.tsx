import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { TOTAL_LESSONS } from '../../data/mathLessons';
import { PROBLEMS } from '../../judge/data/problems';
import { useMyProfile } from '../../lib/ProfileProvider';
import type { PublicProfile } from '../../lib/profileTypes';
import { PAGE_PATHS, profilePath } from '../../lib/routes';
import { tierFor } from '../../lib/scoring';
import { fetchPublicProfile, type PublicProfileResult } from '../../lib/sync/profile';
import { SplitReveal } from '../../ui/SplitReveal';
import { StatePanel } from '../StatePanel';
import { badgesFor } from '../../lib/badges';
import { BadgeRow } from './BadgeRow';
import { CountUp } from './CountUp';
import { TierBar } from './TierMeter';
import { TierEmblem } from './TierEmblem';
import { UsernameForm } from './UsernameForm';

const Stat: React.FC<{ value: React.ReactNode; label: string }> = ({ value, label }) => (
  <div className="snow-ledge flex flex-col gap-3 border-t border-ink py-5 pr-4">
    <span className="num text-[clamp(2.6rem,5vw,4.2rem)]">{value}</span>
    <span className="label">{label}</span>
  </div>
);

const memberSince = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) || d.getFullYear() < 2000 ? null : d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};

const Found: React.FC<{ profile: PublicProfile; own: boolean; changedAt: string | null; onRenamed: (name: string) => void }> = ({ profile, own, changedAt, onRenamed }) => {
  const since = memberSince(profile.createdAt);
  const t = tierFor(profile.rating);
  const badges = badgesFor({
    solved: profile.solved,
    lessonsDone: profile.lessonsDone,
    createdAt: profile.createdAt,
    totalProblems: PROBLEMS.length,
    totalLessons: TOTAL_LESSONS,
  });
  const earned = badges.filter((b) => b.earned).length;
  return (
    <div className="flex flex-col gap-16">
      <header className="grid items-end gap-10 lg:grid-cols-12">
        <div className="flex flex-col gap-5 lg:col-span-8">
          <p className="label enter">Profile</p>
          <SplitReveal as="h1" text={profile.username} className="display block break-all text-[clamp(2.6rem,6vw,5rem)]" />
          {since && (
            <p className="enter text-muted" style={{ '--i': 3 } as React.CSSProperties}>
              Member since {since}
            </p>
          )}
        </div>
        <div className="enter flex items-end gap-6 lg:col-span-4 lg:justify-end" style={{ '--i': 4 } as React.CSSProperties}>
          <TierEmblem rating={profile.rating} cell={30} />
          <div className="flex min-w-[10rem] flex-col gap-2">
            <p className="label">Tier</p>
            <p className="display text-[2.4rem] leading-none">{t.tier.name}</p>
            <p className="text-muted">{t.next ? `${t.toNext} to ${t.next.name}` : 'Top tier'}</p>
            <TierBar rating={profile.rating} />
          </div>
        </div>
      </header>

      <section aria-label="Scores" className="-mt-4 grid grid-cols-2 gap-x-6 lg:grid-cols-4">
        <Stat value={<CountUp value={profile.rating} />} label="Rating" />
        <Stat value={<CountUp value={profile.xp} />} label="XP" />
        <Stat
          value={
            <>
              <CountUp value={profile.solved} />/{PROBLEMS.length}
            </>
          }
          label="Problems solved"
        />
        <Stat
          value={
            <>
              <CountUp value={profile.lessonsDone} />/{TOTAL_LESSONS}
            </>
          }
          label="Lessons done"
        />
      </section>

      <section aria-labelledby="badges-heading" className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-4 border-b border-line pb-3">
          <h2 id="badges-heading" className="display text-[1.9rem]">
            Badges
          </h2>
          <span className="label tabular-nums">
            {earned}/{badges.length}
          </span>
        </div>
        <BadgeRow badges={badges} />
      </section>

      {own && (
        <section aria-label="Your username" className="flex max-w-xl flex-col gap-4 border-t border-line pt-6">
          <p className="max-w-[48ch] text-muted">This is how others see you. Your email and name are never shown.</p>
          <UsernameForm current={profile.username} changedAt={changedAt} onSaved={onRenamed} />
        </section>
      )}
    </div>
  );
};

/** A person's public page: username, tier, rating, XP, and what they have finished. */
export const ProfilePage: React.FC<{ username: string }> = ({ username }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { profile: mine, refresh } = useMyProfile();
  const [state, setState] = useState<PublicProfileResult | { status: 'loading' }>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    fetchPublicProfile(username).then((result) => {
      if (active) setState(result);
    });
    return () => {
      active = false;
    };
  }, [username, attempt]);

  const own = Boolean(user && mine?.username === username);

  const renamed = async (name: string) => {
    await refresh();
    navigate(profilePath(name), { replace: true });
  };

  if (state.status === 'loading') return <StatePanel tone="loading" title="Loading profile" />;
  if (state.status === 'error') {
    return (
      <StatePanel
        tone="error"
        title="Could not load this profile"
        body="Check your connection and try again."
        action={{ label: 'Try again', onClick: () => setAttempt((n) => n + 1) }}
      />
    );
  }
  if (state.status === 'missing') {
    return (
      <div className="flex flex-col gap-6">
        <StatePanel
          title="No one goes by that name"
          body="Check the spelling. The username may also have been changed."
          action={{ label: 'Go to dashboard', onClick: () => navigate(PAGE_PATHS.dashboard) }}
        />
        {user && mine && !mine.username && (
          <p className="text-muted">
            You have not chosen a username yet.{' '}
            <Link to={PAGE_PATHS.dashboard} className="link">
              Choose one on your dashboard.
            </Link>
          </p>
        )}
      </div>
    );
  }
  return <Found profile={state.profile} own={own} changedAt={own ? mine?.usernameChangedAt ?? null : null} onRenamed={renamed} />;
};
