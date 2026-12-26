import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { displayName } from '../../auth/profile';
import { useMyProfile } from '../../lib/ProfileProvider';
import { PAGE_PATHS, profilePath } from '../../lib/routes';
import { LESSON_XP } from '../../lib/scoring';
import { suggestUsername } from '../../lib/username';
import { CountUp } from './CountUp';
import { TierEmblem } from './TierEmblem';
import { TierMeter } from './TierMeter';
import { UsernameForm } from './UsernameForm';

export const RatingSection: React.FC<{ rating: number; xp: number }> = ({ rating, xp }) => {
  const { user, configured } = useAuth();
  const { profile, loading, refresh } = useMyProfile();
  const userId = user?.id;
  const suggestion = useMemo(
    () => suggestUsername([displayName(user), user?.email?.split('@')[0]]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId]
  );

  let identity: React.ReactNode;
  if (!configured) {
    identity = (
      <p className="text-[0.875rem] leading-relaxed text-muted">
        Rating and XP are recorded in this browser.
      </p>
    );
  } else if (!user) {
    identity = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="label">Handle</p>
          <p className="text-[0.84rem] text-muted">Create an account for a public profile.</p>
        </div>
        <Link to={PAGE_PATHS.signup} className="btn btn-secondary btn-sm shrink-0">
          Create account
        </Link>
      </div>
    );
  } else if (loading && !profile) {
    identity = (
      <div className="flex items-baseline justify-between gap-3">
        <p className="label">Handle</p>
        <p role="status" className="text-[0.84rem] text-muted">
          Loading…
        </p>
      </div>
    );
  } else if (profile?.username) {
    identity = (
      <div className="flex items-baseline justify-between gap-3">
        <span className="label">Public profile</span>
        <Link
          to={profilePath(profile.username)}
          className="group display link truncate text-[1.4rem] text-ink!"
        >
          {profile.username} <span aria-hidden="true" className="btn-arrow">↗</span>
        </Link>
      </div>
    );
  } else {
    identity = (
      <UsernameForm current={null} suggestion={suggestion} onSaved={() => void refresh()} />
    );
  }

  return (
    <section aria-label="Your rating" className="flex h-full flex-col justify-between gap-8">
      <div className="flex flex-col gap-7">
        {/* Primary Rating readout */}
        <div className="flex flex-col gap-3">
          <p className="label">Competitive Rating</p>
          <div className="flex items-end justify-between gap-4">
            <p className="num text-[clamp(2.8rem,4.4vw,3.9rem)] leading-none text-ink">
              <CountUp value={rating} />
            </p>
            <TierEmblem rating={rating} cell={13} className="mb-1 shrink-0" />
          </div>
          <TierMeter rating={rating} />
        </div>

        {/* Hairline XP ledger row */}
        <div className="flex items-baseline justify-between gap-4 border-t border-line pt-5">
          <div className="flex flex-col gap-1">
            <p className="label">Total XP</p>
            <p className="text-[0.8rem] text-muted">
              Rating + {LESSON_XP} per lesson
            </p>
          </div>
          <p className="num text-[2rem] leading-none text-ink">
            <CountUp value={xp} />
          </p>
        </div>
      </div>

      <div className="border-t border-line pt-5">{identity}</div>
    </section>
  );
};
