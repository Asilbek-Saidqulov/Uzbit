import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import type { MyProfile } from './profileTypes';
import { claimUsername, fetchMyProfile } from './sync/profile';
import { PENDING_USERNAME_KEY, validateUsername } from './username';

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
  const metaUsername = typeof user?.user_metadata?.username === 'string' ? user.user_metadata.username : null;
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const claimedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    fetchMyProfile(userId).then(async (p) => {
      if (!active) return;
      if (p && p.username === null && !claimedRef.current.has(userId)) {
        let pending: string | null = null;
        try {
          pending = window.localStorage.getItem(PENDING_USERNAME_KEY);
          if (pending) window.localStorage.removeItem(PENDING_USERNAME_KEY);
        } catch {
          /* ignore */
        }
        const candidate = pending || metaUsername;
        if (candidate) {
          claimedRef.current.add(userId);
          const check = validateUsername(candidate);
          if (check.ok) {
            const res = await claimUsername(check.value);
            if (!active) return;
            if (res.ok) {
              const updated = await fetchMyProfile(userId);
              if (!active) return;
              setProfile(updated ?? p);
              setLoading(false);
              return;
            }
          }
        }
      }
      setProfile(p);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [userId, metaUsername]);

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
