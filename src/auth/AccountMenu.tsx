import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import { useMyProfile } from '../lib/ProfileProvider';
import { useProgressData } from '../lib/ProgressProvider';
import { PAGE_PATHS, profilePath } from '../lib/routes';

/**
 * Header account area. Signed out: "Log in" and "Sign up" go to their own pages.
 * Signed in: the account initial (links to your profile once you have a username, otherwise to the dashboard) and "Log out".
 * Hidden when no backend is configured, because there are no accounts to use.
 */
export const AccountMenu: React.FC = () => {
  const { configured, user, loading, signOut } = useAuth();
  const { resetLocal } = useProgressData();
  const { profile } = useMyProfile();
  const navigate = useNavigate();

  if (!configured || loading) return null;

  if (!user) {
    return (
      <div className="flex shrink-0 items-center gap-2">
        <Link to={PAGE_PATHS.login} className="btn btn-ghost btn-sm hidden sm:inline-flex">
          Log in
        </Link>
        <Link to={PAGE_PATHS.signup} className="btn btn-primary btn-sm">
          Sign up
        </Link>
      </div>
    );
  }

  const username = profile?.username ?? null;
  const initial = (username ?? user.email ?? '?').charAt(0).toUpperCase();
  const logOut = async () => {
    await signOut();
    // The next person on this browser starts clean; the account keeps everything.
    resetLocal();
    navigate(PAGE_PATHS.overview);
  };

  return (
    <div className="flex shrink-0 items-center gap-2">
      <Link
        to={username ? profilePath(username) : PAGE_PATHS.dashboard}
        title={username ?? user.email ?? 'Your dashboard'}
        aria-label={username ? `Your profile, ${username}` : 'Your dashboard'}
        className="label flex h-8 w-8 items-center justify-center border border-ink/35 !text-ink transition-all duration-500 ease-[var(--ease)] hover:border-ink hover:bg-ink hover:!text-canvas active:scale-95"
      >
        {initial}
      </Link>
      <button type="button" onClick={logOut} className="btn btn-ghost btn-sm" aria-label="Log out">
        Log out
      </button>
    </div>
  );
};
