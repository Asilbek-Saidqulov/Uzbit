import { supabase } from '@/lib/supabase';
import {
  claimErrorFrom,
  myProfileFromRow,
  publicProfileFromRow,
  type ClaimError,
  type MyProfile,
  type PublicProfile,
} from '../profileTypes';
import { validateUsername } from '../username';

/** The signed-in user's own profile. Null if the request fails, so the page can carry on without it. */
export async function fetchMyProfile(userId: string): Promise<MyProfile | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('username, username_changed_at, rating, xp, solved, lessons_done, created_at')
    .eq('id', userId)
    .maybeSingle();
  if (error) return null;
  return myProfileFromRow(data);
}

/** Is this username free? Null when it could not be checked. The final say belongs to the database when saving. */
export async function checkUsernameAvailable(candidate: string): Promise<boolean | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('username_available', { candidate });
  if (error || typeof data !== 'boolean') return null;
  return data;
}

export type ClaimResult = { ok: true; username: string } | { ok: false; error: ClaimError };

/** Chooses or changes the signed-in user's username. The database checks every rule again. */
export async function claimUsername(candidate: string): Promise<ClaimResult> {
  const check = validateUsername(candidate);
  if (!check.ok) return { ok: false, error: check.problem === 'reserved' ? 'reserved' : 'invalid' };
  if (!supabase) return { ok: false, error: 'offline' };
  const { data, error } = await supabase.rpc('set_username', { new_username: check.value });
  if (error) return { ok: false, error: claimErrorFrom(error) };
  return { ok: true, username: typeof data === 'string' ? data : check.value };
}

export type PublicProfileResult = { status: 'found'; profile: PublicProfile } | { status: 'missing' } | { status: 'error' };

/** Anyone's public profile, signed in or not. */
export async function fetchPublicProfile(username: string): Promise<PublicProfileResult> {
  if (!supabase) return { status: 'error' };
  const { data, error } = await supabase.from('public_profiles').select('*').eq('username', username).maybeSingle();
  if (error) return { status: 'error' };
  const profile = publicProfileFromRow(data);
  return profile ? { status: 'found', profile } : { status: 'missing' };
}
