import type { Language, Verdict } from '../src/judge/types';
import type { Rest } from './supabaseRest';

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
      return (
        (await rest.rpc<boolean>('complete_attempt', {
          p_id: id,
          p_worker: worker,
          p_status: r.status,
          p_verdict: r.verdict,
          p_passed: r.passed,
          p_total: r.total,
          p_max_time_ms: r.maxTimeMs,
          p_message: r.message,
        })) === true
      );
    },
    async release(id, worker) {
      return (await rest.rpc<boolean>('release_attempt', { p_id: id, p_worker: worker })) === true;
    },
  };
}
