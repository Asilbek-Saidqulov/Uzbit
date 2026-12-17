import type { Rest } from './supabaseRest';

/** What `queue_stats()` (migration 0016) reports. Times are seconds; the percentiles are null when nothing was judged recently. */
export interface QueueStats {
  /** Real submissions waiting for a worker. Rejudges are counted separately. */
  queued: number;
  running: number;
  rejudgeBacklog: number;
  /** How long the oldest waiting real submission has waited. 0 when none waits. */
  oldestQueuedAgeS: number;
  judged15m: number;
  failed15m: number;
  waitP50S: number | null;
  waitP95S: number | null;
  judgeP50S: number | null;
  judgeP95S: number | null;
}

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const optional = (v: unknown) => (v === null || v === undefined ? null : count(v));

/** Reads the database's answer strictly: anything odd is "no stats", never a made-up number. */
export function parseQueueStats(x: unknown): QueueStats | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const queued = count(o.queued), running = count(o.running), rejudgeBacklog = count(o.rejudgeBacklog), oldest = count(o.oldestQueuedAgeS);
  if (queued === null || running === null || rejudgeBacklog === null || oldest === null) return null;
  return {
    queued, running, rejudgeBacklog, oldestQueuedAgeS: oldest,
    judged15m: count(o.judged15m) ?? 0,
    failed15m: count(o.failed15m) ?? 0,
    waitP50S: optional(o.waitP50S), waitP95S: optional(o.waitP95S),
    judgeP50S: optional(o.judgeP50S), judgeP95S: optional(o.judgeP95S),
  };
}

/** Asks the database. Null when it cannot be reached or the migration is not applied; callers treat that as "unknown". */
export function restQueueStats(rest: Rest): () => Promise<QueueStats | null> {
  return async () => {
    try {
      return parseQueueStats(await rest.rpc('queue_stats'));
    } catch {
      return null;
    }
  };
}
