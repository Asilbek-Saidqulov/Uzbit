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

/** Your rating and XP on the dashboard, with your username beside them (or the way to get one). */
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
    identity = <p className="text-muted">Your rating and XP are kept in this browser.</p>;
  } else if (!user) {
    identity = (
      <>
        <p className="label">Username</p>
        <p className="max-w-[40ch] text-muted">Create an account to get a username and a public profile.</p>
        <Link to={PAGE_PATHS.signup} className="btn btn-secondary self-start">
          Create an account
        </Link>
      </>
    );
  } else if (loading && !profile) {
    identity = (
      <>
        <p className="label">Username</p>
        <p role="status" className="text-muted">
          Loading…
        </p>
      </>
    );
  } else if (profile?.username) {
    identity = (
      <>
        <p className="label">Username</p>
        <Link to={profilePath(profile.username)} className="display link break-all text-[1.8rem] !text-ink">
          {profile.username}
        </Link>
        <p className="text-muted">This is your public profile.</p>
      </>
    );
  } else {
    identity = (
      <>
        <p className="label">Choose a username</p>
        <p className="max-w-[40ch] text-muted">It shows on your public profile. Your email never does.</p>
        <UsernameForm current={null} suggestion={suggestion} onSaved={() => void refresh()} />
      </>
    );
  }

  return (
    <section aria-label="Your rating" className="snow-ledge grid gap-x-6 gap-y-10 border-t border-ink pt-6 lg:grid-cols-12">
      <div className="flex flex-col gap-3 lg:col-span-4">
        <p className="label">Rating</p>
        <div className="flex items-end gap-6">
          <p className="num text-[clamp(3rem,6vw,4.5rem)] leading-none">
            <CountUp value={rating} />
          </p>
          <TierEmblem rating={rating} cell={14} className="mb-1" />
        </div>
        <TierMeter rating={rating} />
      </div>
      <div className="flex flex-col gap-3 lg:col-span-3">
        <p className="label">XP</p>
        <p className="num text-[clamp(3rem,6vw,4.5rem)] leading-none">
          <CountUp value={xp} />
        </p>
        <p className="text-muted">Your rating, plus {LESSON_XP} for every lesson.</p>
      </div>
      <div className="flex flex-col gap-3 lg:col-span-5">{identity}</div>
    </section>
  );
};
