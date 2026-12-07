/** Shapes and small pure helpers for profiles. No network here, so they can be tested on their own. */

/** Your own profile row: includes things nobody else can see. */
export interface MyProfile {
  username: string | null;
  usernameChangedAt: string | null;
  rating: number;
  xp: number;
  solved: number;
  lessonsDone: number;
  createdAt: string;
}

/** What anyone can see about a person: the public_profiles view, and nothing more. */
export interface PublicProfile {
  username: string;
  rating: number;
  xp: number;
  solved: number;
  lessonsDone: number;
  createdAt: string;
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function myProfileFromRow(row: unknown): MyProfile | null {
  if (!isObject(row)) return null;
  return {
    username: text(row.username),
    usernameChangedAt: text(row.username_changed_at),
    rating: count(row.rating),
    xp: count(row.xp),
    solved: count(row.solved),
    lessonsDone: count(row.lessons_done),
    createdAt: text(row.created_at) ?? new Date(0).toISOString(),
  };
}

export function publicProfileFromRow(row: unknown): PublicProfile | null {
  if (!isObject(row)) return null;
  const username = text(row.username);
  if (!username) return null;
  return {
    username,
    rating: count(row.rating),
    xp: count(row.xp),
    solved: count(row.solved),
    lessonsDone: count(row.lessons_done),
    createdAt: text(row.created_at) ?? new Date(0).toISOString(),
  };
}

export type ClaimError = 'not_signed_in' | 'invalid' | 'reserved' | 'taken' | 'too_soon' | 'offline' | 'unknown';

export const CLAIM_MESSAGES: Record<ClaimError, string> = {
  not_signed_in: 'Log in to choose a username.',
  invalid: 'Use 3 to 20 letters, numbers or underscores, starting with a letter.',
  reserved: 'That name is reserved.',
  taken: 'That username is taken.',
  too_soon: 'You changed your username recently. You can change it again later.',
  offline: 'Accounts are not available right now.',
  unknown: 'Could not save your username. Try again.',
};

/** Turns an error from the set_username function into one of our reasons. The function names its reason in the message. */
export function claimErrorFrom(error: { message?: string; code?: string } | null | undefined): ClaimError {
  const message = error?.message ?? '';
  if (message.includes('username_taken') || error?.code === '23505') return 'taken';
  if (message.includes('changed_recently')) return 'too_soon';
  if (message.includes('reserved_username')) return 'reserved';
  if (message.includes('invalid_username')) return 'invalid';
  if (message.includes('not_signed_in')) return 'not_signed_in';
  return 'unknown';
}
