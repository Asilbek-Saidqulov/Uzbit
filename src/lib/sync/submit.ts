import { supabase } from '@/lib/supabase';
import type { Attempt, SubmissionStatus } from '@/judge/storage';
import type { Verdict } from '@/judge/types';
import { type SubmitInput, type SubmitOutcome } from '../submitOutcome';

export type { SubmitInput, SubmitOutcome } from '../submitOutcome';

export interface QueueProgress {
  id: string;
  status: SubmissionStatus;
  queuePosition: number;
}

const POLL_MS = 900;
const MAX_POLL_MS = 60_000;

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

  let sub = body.submission as {
    id: string;
    status: SubmissionStatus;
    verdict: Verdict;
    passed: number;
    total: number;
    maxTimeMs: number;
    message: string;
    at: number;
    queuePosition: number;
  };

  const deadline = Date.now() + MAX_POLL_MS;
  while ((sub.status === 'queued' || sub.status === 'sending' || sub.status === 'checking') && Date.now() < deadline) {
    onProgress?.({ id: sub.id, status: sub.status, queuePosition: sub.queuePosition ?? 1 });
    await new Promise((r) => setTimeout(r, POLL_MS));

    const pollRes = await fetch(`/api/submit?id=${encodeURIComponent(sub.id)}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => null);
    if (!pollRes || !pollRes.ok) continue;
    const pollBody = await pollRes.json().catch(() => null);
    if (pollBody?.ok && pollBody?.submission) {
      sub = pollBody.submission;
    }
  }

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