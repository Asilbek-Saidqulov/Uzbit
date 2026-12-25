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
import { PageBanner } from '../../ui/PageBanner';
import { StatePanel } from '../StatePanel';
import { badgesFor } from '../../lib/badges';
import { BadgeRow } from './BadgeRow';
import { CountUp } from './CountUp';
import { TierBar } from './TierMeter';
import { TierEmblem } from './TierEmblem';
import { UsernameForm } from './UsernameForm';

const Stat: React.FC<{ value: React.ReactNode; label: string }> = ({ value, label }) => (
  <div className="flex flex-col gap-2 border-t border-line/80 py-4 pr-4">
    <span className="num text-[clamp(2.2rem,4vw,3.4rem)] leading-none text-ink">{value}</span>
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
    <div className="flex flex-col">
      <PageBanner
        plate="monolith"
        horizon
        kicker="Competitor Dossier"
        title={profile.username}
        lead={since ? `Active competitor since ${since}` : 'Verified Uzbit competitor'}
        aside={
          <div className="flex items-center justify-between gap-6 border border-line bg-[#0C0B0A]/85 p-6">
            <div className="flex min-w-[10rem] flex-col gap-2">
              <p className="label text-accent">Current Tier</p>
              <p className="display text-[2.4rem] leading-none text-ink">{t.tier.name}</p>
              <p className="text-[0.9rem] text-muted">{t.next ? `${t.toNext} rating to ${t.next.name}` : 'Top tier reached'}</p>
              <TierBar rating={profile.rating} />
            </div>
            <TierEmblem rating={profile.rating} cell={30} />
          </div>
        }
      >
        <section aria-label="Scores" className="grid grid-cols-2 gap-x-6 lg:grid-cols-4">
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
      </PageBanner>

      <div className="container-shell flex flex-col gap-16 py-14">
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

  if (state.status === 'loading') {
    return (
      <div className="container-shell py-14">
        <StatePanel tone="loading" title="Loading profile" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="container-shell py-14">
        <StatePanel
          tone="error"
          title="Could not load this profile"
          body="Check your connection and try again."
          action={{ label: 'Try again', onClick: () => setAttempt((n) => n + 1) }}
        />
      </div>
    );
  }
  if (state.status === 'missing') {
    return (
      <div className="container-shell flex flex-col gap-6 py-14">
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

  return <Found profile={state.profile} own={own} changedAt={mine?.usernameChangedAt ?? null} onRenamed={renamed} />;
};
