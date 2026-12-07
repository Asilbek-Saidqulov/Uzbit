import { PAGE_PATHS, safeNext } from '@/lib/routes';

/**
 * Where Supabase sends someone after they click an email link or finish signing in with Google or GitHub:
 * the log in page of this very site, carrying the page they were headed to. That page picks the session
 * out of the link, then moves them on to `next`. Errors also land here, which gives them somewhere to show.
 *
 * Supabase only honours addresses on its "Redirect URLs" list (Authentication → URL Configuration);
 * anything else silently falls back to its Site URL. See AUTH_SETUP.md.
 */
export function authRedirectUrl(next: string | null | undefined, origin: string = window.location.origin): string {
  const target = safeNext(next);
  return `${origin.replace(/\/+$/, '')}${PAGE_PATHS.login}?next=${encodeURIComponent(target)}`;
}

/**
 * Reads a failed sign-in out of the address Supabase sent the browser back to (it uses the hash or the query).
 * The text shown is ours: the provider's own wording comes from the address bar, so it is never echoed.
 */
export function readAuthError(hash: string, search: string): string | null {
  const fromHash = new URLSearchParams(hash.replace(/^#/, ''));
  const fromQuery = new URLSearchParams(search);
  const get = (key: string) => fromHash.get(key) ?? fromQuery.get(key);
  const code = get('error_code');
  const error = get('error');
  if (!code && !error && !get('error_description')) return null;
  if (code === 'otp_expired') return 'That email link has expired or was already used. Log in, or sign up again to get a new one.';
  if (code === 'identity_already_exists') return 'That account is already linked to a different login. Log in the way you did before.';
  if (error === 'access_denied') return 'Sign-in was cancelled. Nothing was changed.';
  return 'Something went wrong while signing in. Please try again.';
}

/** The same address with any sign-in error removed, so a reload does not show it again. */
export function withoutAuthError(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  for (const key of ['error', 'error_code', 'error_description']) params.delete(key);
  const rest = params.toString();
  return rest ? `${pathname}?${rest}` : pathname;
}
