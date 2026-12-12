import type { Attempt } from '../judge/storage';
import type { Language, Verdict } from '../judge/types';

export interface SubmitInput {
  problemId: string;
  language: Language;
  code: string;
}

/**
 * What happened to a rated submission.
 *  judged    the server ran every test and saved the result; `attempt` is that saved record.
 *  practice  rated submissions are not available (signed out, or no server), so the caller should run the examples only.
 *  failed    something went wrong that is not the learner's code (rate limit, judge down); nothing was recorded.
 */
export type SubmitOutcome =
  | { status: 'judged'; attempt: Attempt; message: string; maxTimeMs: number }
  | { status: 'practice'; reason: 'signed_out' | 'not_configured' }
  | { status: 'failed'; message: string };

const VERDICTS: readonly string[] = ['accepted', 'wrong_answer', 'runtime_error', 'time_limit', 'memory_limit', 'compile_error'];

/** Turns the server's answer into an outcome. Kept apart from the network call so it can be tested. */
export function outcomeFromResponse(httpStatus: number, body: unknown, input: SubmitInput): SubmitOutcome {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;

  // No such endpoint (the local dev server) or the server has no keys: rated submissions are simply not on.
  // A page of HTML (or nothing) with a success status is a dev or preview server answering for a function that does not exist.
  if (httpStatus === 404 || httpStatus === 405 || b.error === 'not_configured' || (body === null && httpStatus < 300)) {
    return { status: 'practice', reason: 'not_configured' };
  }

  if (b.ok === true) {
    const attempt = b.attempt as { id?: unknown; at?: unknown } | undefined;
    if (
      typeof attempt?.id === 'string' &&
      typeof attempt.at === 'number' &&
      typeof b.verdict === 'string' &&
      VERDICTS.includes(b.verdict) &&
      typeof b.message === 'string' &&
      typeof b.passed === 'number' &&
      typeof b.total === 'number'
    ) {
      return {
        status: 'judged',
        message: b.message,
        maxTimeMs: typeof b.maxTimeMs === 'number' ? b.maxTimeMs : 0,
        attempt: {
          id: attempt.id,
          problemId: input.problemId,
          language: input.language,
          code: input.code,
          verdict: b.verdict as Verdict,
          passed: b.passed,
          total: b.total,
          at: attempt.at,
          verified: true,
        },
      };
    }
    return { status: 'failed', message: 'The server sent an answer that could not be read. Try again.' };
  }

  if (b.error === 'not_signed_in') return { status: 'failed', message: 'Your session has expired. Log in again to submit.' };
  const message = typeof b.message === 'string' && b.message ? b.message : `The server could not judge this (HTTP ${httpStatus}). Try again.`;
  return { status: 'failed', message };
}
