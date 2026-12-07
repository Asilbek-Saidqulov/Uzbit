import { supabase } from '@/lib/supabase';
import { outcomeFromResponse, type SubmitInput, type SubmitOutcome } from '../submitOutcome';

export type { SubmitInput, SubmitOutcome } from '../submitOutcome';

/** Sends a solution to the server to be judged against every test and, if you are signed in, rated. */
export async function submitForRating(input: SubmitInput): Promise<SubmitOutcome> {
  if (!supabase) return { status: 'practice', reason: 'not_configured' };
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { status: 'practice', reason: 'signed_out' };

  let response: Response;
  try {
    response = await fetch('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
    });
  } catch {
    return { status: 'failed', message: 'Could not reach the server. Check your connection and try again.' };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    /* an HTML error page or an empty body: handled by the status below */
  }
  return outcomeFromResponse(response.status, body, input);
}
