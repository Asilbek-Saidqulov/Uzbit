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

/** Your rating and XP on the dashboard, with your username below them (or the way to get one). */
export const RatingSection: React.FC<{ rating: number; xp: number }> = ({ rating, xp }) => {
  const { user, configured } = useAuth();
  const { profile, loading, refresh } = useMyProfile();
  const userId = user?.id;
  const suggestion = useMemo(
    () => suggestUsername([displayName(user), user?.email?.split('@')[0]]),
    // The suggestion is made once per signed-in account, so it does not change while someone types.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId]
  );

  let identity: React.ReactNode;
  if (!configured) {
    identity = <p className="text-[0.875rem] text-muted">Your rating and XP are kept in this browser.</p>;
  } else if (!user) {
    identity = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="label">Username</p>
          <p className="text-[0.875rem] text-muted">Create an account for a public profile.</p>
        </div>
        <Link to={PAGE_PATHS.signup} className="btn btn-secondary btn-sm shrink-0">
          Create account
        </Link>
      </div>
    );
  } else if (loading && !profile) {
    identity = (
      <div className="flex items-baseline justify-between gap-3">
        <p className="label">Username</p>
        <p role="status" className="text-[0.875rem] text-muted">
          Loading…
        </p>
      </div>
    );
  } else if (profile?.username) {
    identity = (
      <div className="flex items-baseline justify-between gap-3">
        <span className="label">Profile</span>
        <Link to={profilePath(profile.username)} className="display link truncate text-[1.35rem] !text-ink">
          {profile.username}
        </Link>
      </div>
    );
  } else {
    identity = (
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <p className="label">Choose a username</p>
          <p className="text-[0.8rem] text-muted">Email stays private</p>
        </div>
        <UsernameForm current={null} suggestion={suggestion} onSaved={() => void refresh()} />
      </div>
    );
  }

  return (
    <section aria-label="Your rating" className="flex h-full flex-col justify-between gap-6">
      <div className="grid grid-cols-2 gap-6">
        <div className="flex flex-col gap-2.5">
          <p className="label">Rating</p>
          <div className="flex items-end gap-4">
            <p className="num text-[clamp(2.4rem,3.6vw,3.3rem)] leading-none">
              <CountUp value={rating} />
            </p>
            <TierEmblem rating={rating} cell={12} className="mb-0.5" />
          </div>
          <TierMeter rating={rating} />
        </div>

        <div className="flex flex-col gap-2.5">
          <p className="label">XP</p>
          <p className="num text-[clamp(2.4rem,3.6vw,3.3rem)] leading-none">
            <CountUp value={xp} />
          </p>
          <p className="text-[0.875rem] leading-snug text-muted">
            Rating + {LESSON_XP} per lesson.
          </p>
        </div>
      </div>

      <div className="border-t border-line pt-4">{identity}</div>
    </section>
  );
};
