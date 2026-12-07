import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { backendConfigured, supabase } from '@/lib/supabase';
import { claimUsername } from '@/lib/sync/profile';
import { normalizeUsername, PENDING_USERNAME_KEY, validateUsername } from '@/lib/username';
import { authRedirectUrl } from './redirect';

/** Providers switched on in the Supabase dashboard (Authentication → Providers). */
export type OAuthProvider = 'google' | 'github';

export interface AuthState {
  /** False when the backend is not configured: the app then runs in the browser only. */
  configured: boolean;
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  /** `next` is the page to open after the confirmation link. Resolves to an error message, or null on success. */
  signUp: (email: string, password: string, name: string, username: string, next?: string | null) => Promise<string | null>;
  /** Sends the browser to the provider. When it succeeds the page navigates away, so there is nothing to wait for. */
  signInWithProvider: (provider: OAuthProvider, next?: string | null) => Promise<string | null>;
  /** Sends the confirmation email again, with a link to this site. */
  resendConfirmation: (email: string, next?: string | null) => Promise<string | null>;
  signOut: () => Promise<void>;
}

/** Exported so tests can supply a signed-in user without a backend. */
export const AuthContext = createContext<AuthState | null>(null);

/** Keeps the signed-in user in one place for the whole app. Errors are returned as text, for display. */
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(backendConfigured);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) return 'Accounts are not set up yet.';
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return error ? error.message : null;
  }, []);

  const signUp = useCallback(async (email: string, password: string, name: string, username: string, next?: string | null) => {
    if (!supabase) return 'Accounts are not set up yet.';
    const cleanUsername = normalizeUsername(username);
    const check = validateUsername(cleanUsername);
    if (!check.ok) return check.message;

    try {
      window.localStorage.setItem(PENDING_USERNAME_KEY, check.value);
    } catch {
      /* ignore */
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name, username: check.value }, emailRedirectTo: authRedirectUrl(next) },
    });
    if (error) {
      try {
        window.localStorage.removeItem(PENDING_USERNAME_KEY);
      } catch {
        /* ignore */
      }
      return error.message;
    }
    // Supabase answers "success" for an address that already has an account, with no identities, and sends nothing.
    // Without this the learner would wait for an email that never comes.
    if (data.user && data.user.identities?.length === 0) {
      try {
        window.localStorage.removeItem(PENDING_USERNAME_KEY);
      } catch {
        /* ignore */
      }
      return 'An account with this email already exists. Log in instead, or continue with Google or GitHub if you signed up that way.';
    }
    if (data.session) {
      await claimUsername(check.value);
      try {
        window.localStorage.removeItem(PENDING_USERNAME_KEY);
      } catch {
        /* ignore */
      }
    }
    return null;
  }, []);

  const signInWithProvider = useCallback(async (provider: OAuthProvider, next?: string | null) => {
    if (!supabase) return 'Accounts are not set up yet.';
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: authRedirectUrl(next) } });
    return error ? error.message : null;
  }, []);

  const resendConfirmation = useCallback(async (email: string, next?: string | null) => {
    if (!supabase) return 'Accounts are not set up yet.';
    const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: authRedirectUrl(next) } });
    return error ? error.message : null;
  }, []);

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut();
  }, []);

  const value = useMemo<AuthState>(
    () => ({ configured: backendConfigured, user: session?.user ?? null, loading, signIn, signUp, signInWithProvider, resendConfirmation, signOut }),
    [session, loading, signIn, signUp, signInWithProvider, resendConfirmation, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
