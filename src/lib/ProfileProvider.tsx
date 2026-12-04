import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import type { MyProfile } from './profileTypes';
import { fetchMyProfile } from './sync/profile';

interface ProfileContextValue {
  /** The signed-in user's own profile, once loaded. Null when signed out or while loading. */
  profile: MyProfile | null;
  loading: boolean;
  /** Loads it again, for example after choosing a username. */
  refresh: () => Promise<void>;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

/** Keeps the signed-in user's own profile (username, server-side rating and XP) in one place. */
export const ProfileProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    fetchMyProfile(userId).then((p) => {
      if (!active) return;
      setProfile(p);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const refresh = useCallback(async () => {
    if (!userId) return;
    setProfile(await fetchMyProfile(userId));
  }, [userId]);

  const value = useMemo<ProfileContextValue>(() => ({ profile, loading, refresh }), [profile, loading, refresh]);
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
};

const EMPTY: ProfileContextValue = { profile: null, loading: false, refresh: async () => {} };

/** Safe to call anywhere: without the provider (in tests, say) it simply reports no profile. */
export function useMyProfile(): ProfileContextValue {
  return useContext(ProfileContext) ?? EMPTY;
}
