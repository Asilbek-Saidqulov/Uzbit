import { supabase } from '@/lib/supabase';
import type { Attempt, SubmissionStatus } from '@/judge/storage';
import type { Verdict } from '@/judge/types';
import { type SubmitInput, type SubmitOutcome } from '../submitOutcome';
import { trackSubmission, type RealtimeState, type TrackedSubmission } from './trackSubmission';

export type { SubmitInput, SubmitOutcome } from '../submitOutcome';

export interface QueueProgress {
  id: string;
  status: SubmissionStatus;
  queuePosition: number;
}

// While the realtime channel works, polling is only a safety net (and the source of the queue position).
const FAST_POLL_MS = 900;
const QUEUED_POLL_MS = 2_500;
const RUNNING_POLL_MS = 5_000;
const MAX_WAIT_MS = 120_000;

/** Rows pushed by Supabase Realtime use database column names. */
function fromRow(row: Record<string, unknown>): Partial<TrackedSubmission> {
  const out: Partial<TrackedSubmission> = {};
  if (typeof row.status === 'string') out.status = row.status as TrackedSubmission['status'];
  if (typeof row.verdict === 'string') out.verdict = row.verdict as Verdict;
  if (typeof row.passed === 'number') out.passed = row.passed;
  if (typeof row.total === 'number') out.total = row.total;
  if (typeof row.max_time_ms === 'number') out.maxTimeMs = row.max_time_ms;
  if (typeof row.message === 'string') out.message = row.message;
  return out;
}

/** Subscribes to changes of one of your own submissions. Row level security limits what can arrive. */
function subscribeToAttempt(id: string, onRow: (row: Partial<TrackedSubmission>) => void, onState: (s: RealtimeState) => void): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel = client
    .channel(`attempt-${id}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'attempts', filter: `id=eq.${id}` }, (payload) =>
      onRow(fromRow(payload.new as Record<string, unknown>))
    )
    .subscribe((status) => onState(status === 'SUBSCRIBED' ? 'subscribed' : 'failed'));
  return () => { void client.removeChannel(channel); };
}

export async function submitForRating(
  input: SubmitInput,
  onProgress?: (progress: QueueProgress) => void
): Promise<SubmitOutcome> {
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

  let body: any = null;
  try {
    body = await response.json();
  } catch {
    /* ignore */
  }

  if (response.status === 404 || response.status === 405 || body?.error === 'not_configured' || (body === null && response.status < 300)) {
    return { status: 'practice', reason: 'not_configured' };
  }
  if (!body?.ok || !body?.submission?.id) {
    const msg = typeof body?.message === 'string' && body.message ? body.message : `The server could not judge this (HTTP ${response.status}).`;
    return { status: 'failed', message: msg };
  }

  const sub = await trackSubmission(
    body.submission as TrackedSubmission,
    { maxMs: MAX_WAIT_MS, fastPollMs: FAST_POLL_MS, queuedPollMs: QUEUED_POLL_MS, runningPollMs: RUNNING_POLL_MS, onProgress },
    {
      subscribe: supabase ? subscribeToAttempt : undefined,
      fetchStatus: async (id) => {
        const res = await fetch(`/api/submit?id=${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
        if (!res || !res.ok) return null;
        const pollBody = await res.json().catch(() => null);
        return pollBody?.ok && pollBody?.submission ? (pollBody.submission as TrackedSubmission) : null;
      },
    }
  );

  if (sub.status === 'failed' || sub.verdict === 'unavailable') {
    return { status: 'failed', message: sub.message || 'Judge service unavailable. Try again.' };
  }
  if (sub.status !== 'judged') {
    return { status: 'failed', message: 'Submission timed out in the queue. Check the Submissions tab shortly.' };
  }

  const attempt: Attempt = {
    id: sub.id,
    problemId: input.problemId,
    language: input.language,
    code: input.code,
    verdict: sub.verdict,
    passed: sub.passed,
    total: sub.total,
    at: sub.at,
    verified: true,
    status: 'judged',
    maxTimeMs: sub.maxTimeMs,
    message: sub.message,
  };

  return {
    status: 'judged',
    attempt,
    message: sub.message || 'Judged',
    maxTimeMs: sub.maxTimeMs ?? 0,
  };
}