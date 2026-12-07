/**
 * Usernames: the public handle shown on profiles and, later, leaderboards.
 * The same rules are enforced again in the database (supabase/migrations/0003), so a crafted request cannot get around them.
 */

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
/** A username can be changed again this many days after it was last changed. The first choice is free. */
export const USERNAME_COOLDOWN_DAYS = 30;
/** Stored in localStorage between sign-up and email confirmation so ProfileProvider can claim it automatically. */
export const PENDING_USERNAME_KEY = 'uzbit:pending_username';

/** Words nobody may take, so no one can pose as the site or as a page address. Keep in step with the migration. */
export const RESERVED_USERNAMES: readonly string[] = [
  'admin', 'administrator', 'moderator', 'mod', 'staff', 'support', 'help', 'system', 'root', 'official', 'team',
  'uzbit', 'judge', 'api', 'www', 'null', 'undefined',
  'login', 'signup', 'dashboard', 'learn', 'explore', 'practice', 'profile', 'settings', 'leaderboard', 'u', 'me',
];

const RESERVED = new Set(RESERVED_USERNAMES);

export type UsernameProblem = 'too_short' | 'too_long' | 'bad_characters' | 'bad_start' | 'bad_underscore' | 'reserved';

export type UsernameCheck = { ok: true; value: string } | { ok: false; problem: UsernameProblem; message: string };

export const USERNAME_MESSAGES: Record<UsernameProblem, string> = {
  too_short: `Use at least ${USERNAME_MIN} characters.`,
  too_long: `Use at most ${USERNAME_MAX} characters.`,
  bad_characters: 'Use only letters a–z, numbers and underscores.',
  bad_start: 'Start with a letter.',
  bad_underscore: 'No double underscores, and do not end with one.',
  reserved: 'That name is reserved.',
};

/** Usernames are lowercase, so "Aziz" and "aziz" are the same person. */
export const normalizeUsername = (raw: string): string => raw.trim().toLowerCase();

export function validateUsername(raw: string): UsernameCheck {
  const value = normalizeUsername(raw);
  const fail = (problem: UsernameProblem): UsernameCheck => ({ ok: false, problem, message: USERNAME_MESSAGES[problem] });
  if (value.length < USERNAME_MIN) return fail('too_short');
  if (value.length > USERNAME_MAX) return fail('too_long');
  if (!/^[a-z0-9_]+$/.test(value)) return fail('bad_characters');
  if (!/^[a-z]/.test(value)) return fail('bad_start');
  if (value.includes('__') || value.endsWith('_')) return fail('bad_underscore');
  if (RESERVED.has(value)) return fail('reserved');
  return { ok: true, value };
}

/**
 * A username to offer someone who has not chosen one, made from their name or the start of their email.
 * Names in other scripts have no letters a–z, so they fall through to the next source and finally to "learner".
 * `random` is a parameter so the result can be fixed in tests.
 */
export function suggestUsername(sources: (string | null | undefined)[], random: () => number = Math.random): string {
  let base = '';
  for (const source of sources) {
    const cleaned = (source ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^[0-9_]+/, '');
    if (/[a-z]/.test(cleaned)) {
      base = cleaned;
      break;
    }
  }
  const digits = () => String(1000 + Math.floor(random() * 9000));
  // Nothing usable in any source: a generic name with digits, so two such people do not clash.
  if (!base) return `learner${digits()}`;

  const whole = base.slice(0, USERNAME_MAX).replace(/_+$/g, '');
  if (whole.length >= USERNAME_MIN + 2 && validateUsername(whole).ok) return whole;
  // Too short, or reserved: add four digits, keeping the result within the limit.
  const stem = whole.slice(0, USERNAME_MAX - 4).replace(/_+$/g, '') || 'learner';
  return `${stem}${digits()}`;
}

/** Whether a username can be changed now, and if not, when it can. */
export function usernameChangeStatus(
  currentUsername: string | null | undefined,
  changedAt: string | number | Date | null | undefined,
  now: Date = new Date()
): { allowed: boolean; nextAt?: Date } {
  if (!currentUsername || !changedAt) return { allowed: true };
  const changed = new Date(changedAt);
  if (Number.isNaN(changed.getTime())) return { allowed: true };
  const next = new Date(changed.getTime() + USERNAME_COOLDOWN_DAYS * 86_400_000);
  return next.getTime() > now.getTime() ? { allowed: false, nextAt: next } : { allowed: true };
}
