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
export interface QueueStore {
  claim(worker: string, perUser: number): Promise<ClaimedJob | null>;
  markChecking(id: string, worker: string): Promise<boolean>;
  heartbeat(id: string, worker: string): Promise<boolean>;
  complete(id: string, worker: string, result: Completion): Promise<boolean>;
  release(id: string, worker: string): Promise<boolean>;
}

/** The queue as reached through Supabase's HTTP API (migrations 0011 and 0012). */
export function restQueueStore(rest: Rest): QueueStore {
  // Before migration 0015 only the older complete_attempt exists. If the new one is missing, fall back to it (and
  // remember), so deploying this worker before the migration loses only the extra detail, never a verdict.
  let hasV2 = true;
  return {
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
  };
}
