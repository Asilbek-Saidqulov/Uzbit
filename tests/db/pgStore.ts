import type { Pool } from 'pg';
import type { ClaimedJob, Completion, QueueStore } from '../../server/queue.ts';

/** The same QueueStore the worker uses in production, but talking to Postgres directly (no HTTP in between). */
export function pgQueueStore(pool: Pool): QueueStore {
  const bool = async (sql: string, args: unknown[]) => (await pool.query(sql, args)).rows[0].ok === true;
  return {
    async claim(worker, perUser) {
      const { rows } = await pool.query('select * from public.claim_next_submission($1, $2)', [worker, perUser]);
      return (rows[0] as ClaimedJob | undefined) ?? null;
    },
    markChecking: (id, worker) => bool('select public.mark_attempt_checking($1, $2) as ok', [id, worker]),
    heartbeat: (id, worker) => bool('select public.heartbeat_lease($1, $2) as ok', [id, worker]),
    complete: (id, worker, r: Completion) =>
      bool('select public.complete_attempt_v2($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) as ok', [
        id, worker, r.status, r.verdict, r.passed, r.total, r.maxTimeMs, r.message,
        r.results ? JSON.stringify(r.results) : null, r.testSetHash ?? null, r.judgeInfo ? JSON.stringify(r.judgeInfo) : null,
      ]),
    release: (id, worker) => bool('select public.release_attempt($1, $2) as ok', [id, worker]),
    retry: async (id, worker, info) => (await pool.query('select public.retry_attempt($1, $2, $3) as r', [id, worker, info.message])).rows[0].r,
  };
}
