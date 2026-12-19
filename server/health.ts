import type { QueueStats } from './queueStats';
import type { WorkerSnapshot } from './worker';

export type HealthStatus = 'ok' | 'degraded' | 'unhealthy';

export interface HealthReport {
  status: HealthStatus;
  /** Plain-language causes, most serious first. Empty when ok. */
  reasons: string[];
}

export interface Thresholds {
  /** A freshly started worker is not judged until it has had this long to make its first call. */
  startupGraceMs: number;
  /** Unhealthy when no call to the queue has succeeded for this long: the database or its API is unreachable. */
  maxNoClaimOkMs: number;
  /** Unhealthy when an idle slot has not asked for work for this long: its loop has died. */
  maxSlotSilenceMs: number;
  /** Unhealthy when one job has been running this long. The judge gives up after about 20 seconds. */
  maxJobMs: number;
  /** Unhealthy when this many of the most recent results in a row could not be judged or saved. */
  failureRun: number;
  /** Degraded when the oldest waiting submission has waited this long, unhealthy at the second figure. */
  queueDegradedAgeS: number;
  queueUnhealthyAgeS: number;
  /** Degraded as soon as the circuit breaker is open (the judge is failing); unhealthy once it has been open this long. */
  maxJudgeDownMs: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  startupGraceMs: 30_000,
  maxNoClaimOkMs: 60_000,
  maxSlotSilenceMs: 60_000,
  maxJobMs: 300_000,
  failureRun: 5,
  queueDegradedAgeS: 120,
  queueUnhealthyAgeS: 600,
  maxJudgeDownMs: 120_000,
};

/** Overrides from the environment, for tuning without a code change. Anything missing or not a whole number keeps its default. */
export function thresholdsFromEnv(env: Record<string, string | undefined>): Thresholds {
  const int = (v: string | undefined, d: number) => (v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : d);
  const d = DEFAULT_THRESHOLDS;
  return {
    startupGraceMs: int(env.HEALTH_STARTUP_GRACE_MS, d.startupGraceMs),
    maxNoClaimOkMs: int(env.HEALTH_MAX_NO_QUEUE_MS, d.maxNoClaimOkMs),
    maxSlotSilenceMs: int(env.HEALTH_MAX_SLOT_SILENCE_MS, d.maxSlotSilenceMs),
    maxJobMs: int(env.HEALTH_MAX_JOB_MS, d.maxJobMs),
    failureRun: int(env.HEALTH_FAILURE_RUN, d.failureRun),
    queueDegradedAgeS: int(env.HEALTH_QUEUE_DEGRADED_S, d.queueDegradedAgeS),
    queueUnhealthyAgeS: int(env.HEALTH_QUEUE_UNHEALTHY_S, d.queueUnhealthyAgeS),
    maxJudgeDownMs: int(env.HEALTH_MAX_JUDGE_DOWN_MS, d.maxJudgeDownMs),
  };
}

const secs = (ms: number) => Math.round(ms / 1000);
/** A result that means "this could not be judged or saved": failed, unsaved, or handed back for another try. */
const isFailure = (o: string | undefined) => o === 'failed' || o === 'unsaved' || o === 'retried';

/**
 * Decides whether judging is healthy, from facts only.
 *
 *   unhealthy: something is broken and needs a person (loops dead, database unreachable, judge failing, queue stuck).
 *   degraded : still working, but worth a look (the queue is backing up, many recent failures, stats unavailable).
 *
 * `stats` is null when the database could not be asked, or the migration is not applied; that is "unknown", never "fine".
 */
export function evaluateHealth(snap: WorkerSnapshot, stats: QueueStats | null, now: number, t: Thresholds = DEFAULT_THRESHOLDS): HealthReport {
  const bad: string[] = [];
  const warn: string[] = [];
  const uptime = now - snap.startedAt;
  const settled = uptime > t.startupGraceMs;

  // While the circuit breaker is open the slots stop claiming ON PURPOSE, so a quiet queue connection is expected then.
  const claiming = snap.slots.length === 0 || snap.slots.some((s) => s.state !== 'paused');

  if (settled && claiming) {
    const since = snap.lastClaimOkAt === null ? uptime : now - snap.lastClaimOkAt;
    if (since > t.maxNoClaimOkMs) {
      bad.push(snap.lastClaimOkAt === null
        ? `The queue has never been reachable since this worker started ${secs(uptime)}s ago (${snap.claimErrors} failed attempts).`
        : `The queue has not been reachable for ${secs(since)}s (${snap.claimErrors} failed attempts in a row).`);
    } else if (snap.claimErrors >= 3) {
      warn.push(`The last ${snap.claimErrors} queue checks failed.`);
    }
  }

  const breaker = snap.judge?.breaker;
  if (breaker && breaker.state !== 'closed' && breaker.openSince !== null) {
    const down = now - breaker.openSince;
    const why = breaker.lastReason ? ` Last problem: ${breaker.lastReason}.` : '';
    if (breaker.state === 'open' && down > t.maxJudgeDownMs) bad.push(`The judge has been failing for ${secs(down)}s, so no submissions are being taken.${why}`);
    else warn.push(`The judge is failing (${breaker.state === 'open' ? 'waiting for it to recover' : 'testing whether it recovered'}, ${secs(down)}s).${why}`);
  }

  snap.slots.forEach((s, i) => {
    if (s.state === 'idle' && now - s.lastClaimAt > t.maxSlotSilenceMs && settled) {
      bad.push(`Judging slot ${i} has not asked for work for ${secs(now - s.lastClaimAt)}s; its loop has stopped.`);
    }
    if (s.state === 'processing' && s.jobStartedAt !== null && now - s.jobStartedAt > t.maxJobMs) {
      bad.push(`Judging slot ${i} has been on one submission for ${secs(now - s.jobStartedAt)}s.`);
    }
  });

  let run = 0;
  for (let i = snap.recent.length - 1; i >= 0; i--) {
    if (isFailure(snap.recent[i])) run++;
    else break;
  }
  if (run >= t.failureRun) bad.push(`The last ${run} submissions could not be judged or saved. The judge or the database may be down.`);
  else {
    const last10 = snap.recent.slice(-10);
    const failed = last10.filter(isFailure).length;
    if (failed >= 4 && failed / last10.length >= 0.5) warn.push(`${failed} of the last ${last10.length} submissions could not be judged.`);
  }

  if (stats) {
    if (stats.oldestQueuedAgeS >= t.queueUnhealthyAgeS) bad.push(`A submission has been waiting ${stats.oldestQueuedAgeS}s. The queue is stuck.`);
    else if (stats.oldestQueuedAgeS >= t.queueDegradedAgeS) warn.push(`The queue is backing up: the oldest submission has waited ${stats.oldestQueuedAgeS}s (${stats.queued} waiting).`);
  } else if (settled) {
    warn.push('Queue numbers are unavailable (database unreachable, or migration 0016 is not applied).');
  }

  return { status: bad.length ? 'unhealthy' : warn.length ? 'degraded' : 'ok', reasons: [...bad, ...warn] };
}
