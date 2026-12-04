import type { User } from '@supabase/supabase-js';

/**
 * The name to greet someone with. Email sign-ups store `name`; Google sends `full_name`;
 * GitHub sends `user_name`. Falls back to the part of the email before the @.
 */
export function displayName(user: User | null | undefined): string | undefined {
  if (!user) return undefined;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const pick = (key: string) => (typeof meta[key] === 'string' && (meta[key] as string).trim() ? (meta[key] as string).trim() : undefined);
  const full = pick('name') ?? pick('full_name') ?? pick('user_name');
  // A full name reads better as a first name in "Welcome back, Aziz".
  return full ? full.split(/\s+/)[0] : user.email?.split('@')[0];
}
