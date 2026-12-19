import type { Language, Verdict } from '../src/judge/types';
import type { TestOutcome } from '../src/judge/engine/serverJudge';
import { RestError, type Rest } from './supabaseRest';

export interface ClaimedJob {
  id: string;
  user_id: string;
  problem_id: string;
  language: Language;
  code: string;
  created_at: string;
}

export interface Completion {
  status: 'judged' | 'failed';
  verdict: Verdict;
  passed: number;
  total: number;
  maxTimeMs: number;
  message: string;
  /** Per-test outcomes, a fingerprint of the tests used, and what judged it. Saved in the judgement history. */
  results?: TestOutcome[];
  testSetHash?: string;
  judgeInfo?: Record<string, unknown>;
}

/**
 * Everything the worker does to the queue. Every write is fenced by the worker's name: it returns false when the job
 * is no longer this worker's (its lease ran out and someone else took it), and the worker must then drop its result.
 */
/** What happened to a job that was handed back because the judge could not run it. */
export type RetryResult =
  /** Back in the queue with its place kept; it will be judged again. */
  | 'requeued'
  /** It had used up its retries, so it was saved as "unavailable" (counts for nothing). A rejudge got its old result back instead. */
  | 'failed'
  /** The job is no longer this worker's; nothing was changed. */
  | 'lost';

export interface QueueStore {
  claim(worker: string, perUser: number): Promise<ClaimedJob | null>;
  markChecking(id: string, worker: string): Promise<boolean>;
  heartbeat(id: string, worker: string): Promise<boolean>;
  complete(id: string, worker: string, result: Completion): Promise<boolean>;
  release(id: string, worker: string): Promise<boolean>;
  /**
   * The judge could not run this job (down, busy, failing). Puts it back in the queue, counted against its 3 retries,
   * or saves it as unavailable when none are left. `message` is what the person sees in that last case; `total` is the
   * number of tests, kept for the fallback below.
   */
  retry(id: string, worker: string, info: { message: string; total: number }): Promise<RetryResult>;
}

/** The queue as reached through Supabase's HTTP API (migrations 0011 and 0012). */
export function restQueueStore(rest: Rest): QueueStore {
  // Before migration 0015 only the older complete_attempt exists. If the new one is missing, fall back to it (and
  // remember), so deploying this worker before the migration loses only the extra detail, never a verdict.
  let hasV2 = true;
  let hasRetry = true;
  const store: QueueStore = {
    async claim(worker, perUser) {
      const rows = await rest.rpc<ClaimedJob[]>('claim_next_submission', { p_worker: worker, p_per_user: perUser });
      return rows?.[0] ?? null;
    },
    async markChecking(id, worker) {
      return (await rest.rpc<boolean>('mark_attempt_checking', { p_id: id, p_worker: worker })) === true;
    },
    async heartbeat(id, worker) {
      return (await rest.rpc<boolean>('heartbeat_lease', { p_id: id, p_worker: worker })) === true;
    },
    async complete(id, worker, r) {
      const base = {
        p_id: id,
        p_worker: worker,
        p_status: r.status,
        p_verdict: r.verdict,
        p_passed: r.passed,
        p_total: r.total,
        p_max_time_ms: r.maxTimeMs,
        p_message: r.message,
      };
      if (hasV2) {
        try {
          return (
            (await rest.rpc<boolean>('complete_attempt_v2', {
              ...base,
              p_results: r.results ?? null,
              p_test_set_hash: r.testSetHash ?? null,
              p_judge_info: r.judgeInfo ?? null,
            })) === true
          );
        } catch (e) {
          if (!(e instanceof RestError && e.status === 404)) throw e;
          hasV2 = false; // migration 0015 is not applied yet
        }
      }
      return (await rest.rpc<boolean>('complete_attempt', base)) === true;
    },
    async release(id, worker) {
      return (await rest.rpc<boolean>('release_attempt', { p_id: id, p_worker: worker })) === true;
    },
    async retry(id, worker, info) {
      // Before migration 0018 only the old behaviour exists: save the job as unavailable. Deploying the worker first
      // therefore costs nothing but the retry.
      if (hasRetry) {
        try {
          const result = await rest.rpc<string>('retry_attempt', { p_id: id, p_worker: worker, p_message: info.message });
          if (result === 'requeued' || result === 'failed' || result === 'lost') return result;
          throw new Error(`retry_attempt answered ${JSON.stringify(result)}`);
        } catch (e) {
          if (!(e instanceof RestError && e.status === 404)) throw e;
          hasRetry = false;
        }
      }
      const saved = await store.complete(id, worker, { status: 'failed', verdict: 'unavailable', passed: 0, total: info.total, maxTimeMs: 0, message: info.message });
      return saved ? 'failed' : 'lost';
    },
  };
  return store;
}
