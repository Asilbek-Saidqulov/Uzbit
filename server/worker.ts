import type { BreakerSnapshot } from './judgeBreaker';
import { processJob, type JobDeps, type JobOutcome } from './processJob';
import type { ClaimedJob } from './queue';
import type { RunBudgetStats } from './runBudget';

export interface WorkerOptions {
  /** How many submissions this process judges at the same time. */
  concurrency: number;
  /** The most one person may have running across all workers. */
  perUser: number;
  /** Idle polling starts here and doubles up to idleMaxMs while the queue is empty. */
  idleMinMs: number;
  idleMaxMs: number;
}

/** What one slot is doing, as timestamps (ms since epoch), so a caller can tell "working" from "stuck". */
export interface SlotSnapshot {
  /** paused: waiting for the judge to come back (the circuit breaker is open), so it is not asking for work on purpose. */
  state: 'idle' | 'processing' | 'paused';
  /** The last time this slot asked the queue for work. */
  lastClaimAt: number;
  /** When the current job started, while processing. */
  jobStartedAt: number | null;
}

export interface WorkerSnapshot {
  startedAt: number;
  slots: SlotSnapshot[];
  /** The last time a claim call completed without error (even if the queue was empty). Null until the first. */
  lastClaimOkAt: number | null;
  /** Claim calls that failed in a row. */
  claimErrors: number;
  /** The outcomes of the most recent jobs, oldest first (at most 20). */
  recent: JobOutcome[];
  counts: Record<JobOutcome | 'claimed', number>;
  /** The judge's side: the circuit breaker and the run budget. Absent when the worker runs without them. */
  judge?: { breaker: BreakerSnapshot | null; budget: RunBudgetStats | null };
}

export interface WorkerHandle {
  snapshot(): WorkerSnapshot;
  /** Stops taking new work, waits up to graceMs for running jobs, then hands any still running back to the queue. */
  stop(graceMs: number): Promise<{ released: number }>;
  inFlight(): number;
  counts(): Record<JobOutcome | 'claimed', number>;
}

export function startWorker(deps: JobDeps, options: WorkerOptions): WorkerHandle {
  const { store, worker, log } = deps;
  let stopping = false;
  const sleepers = new Set<() => void>();
  const running = new Map<string, ClaimedJob>();
  const counts = { claimed: 0, judged: 0, retried: 0, failed: 0, lost: 0, unsaved: 0 };
  const stopCtl = new AbortController();
  const startedAt = Date.now();
  const slotStates: SlotSnapshot[] = Array.from({ length: Math.max(1, options.concurrency) }, () => ({ state: 'idle', lastClaimAt: startedAt, jobStartedAt: null }));
  let lastClaimOkAt: number | null = null;
  let claimErrors = 0;
  const recent: JobOutcome[] = [];

  /** Sleeps, but ends early (and frees its timer) when the worker is stopped. */
  const idle = (ms: number) =>
    new Promise<void>((resolve) => {
      if (stopping) return resolve();
      const done = () => { clearTimeout(timer); sleepers.delete(done); resolve(); };
      const timer = setTimeout(done, ms);
      sleepers.add(done);
    });

  async function slot(n: number): Promise<void> {
    let wait = options.idleMinMs;
    while (!stopping) {
      // While the judge is failing nobody claims work: a claimed job would only wait out its deadline and use up a retry.
      if (deps.breaker && deps.breaker.snapshot().state === 'open') {
        slotStates[n].state = 'paused';
        const resumed = await deps.breaker.ready(stopCtl.signal);
        slotStates[n].state = 'idle';
        slotStates[n].lastClaimAt = Date.now();
        if (!resumed || stopping) break;
      }
      let job: ClaimedJob | null = null;
      slotStates[n].lastClaimAt = Date.now();
      try {
        job = await store.claim(worker, options.perUser);
        lastClaimOkAt = Date.now();
        claimErrors = 0;
      } catch (e) {
        claimErrors++;
        log('warn', 'claim_error', { slot: n, error: String(e) });
        await idle(Math.min(wait * 2, options.idleMaxMs));
        wait = Math.min(wait * 2, options.idleMaxMs);
        continue;
      }
      if (stopping) {
        // Stop was requested while the claim was in flight. A job we just got goes straight back, untouched.
        if (job) await store.release(job.id, worker).catch((e) => log('warn', 'release_failed', { job: job!.id, error: String(e) }));
        break;
      }
      if (!job) {
        await idle(wait);
        wait = Math.min(wait * 2, options.idleMaxMs);
        continue;
      }
      wait = options.idleMinMs;
      if (deps.breaker && deps.breaker.snapshot().state === 'open') {
        // The breaker opened while this claim was in flight. Hand the job straight back, untouched and not counted as a retry.
        await store.release(job.id, worker).catch((e) => log('warn', 'release_failed', { job: job!.id, error: String(e) }));
        continue;
      }
      counts.claimed++;
      running.set(job.id, job);
      slotStates[n].state = 'processing';
      slotStates[n].jobStartedAt = Date.now();
      log('info', 'job_claimed', { slot: n, job: job.id, problem: job.problem_id, language: job.language });
      try {
        const outcome = await processJob(deps, job);
        counts[outcome]++;
        recent.push(outcome);
        if (recent.length > 20) recent.shift();
      } finally {
        running.delete(job.id);
        slotStates[n].state = 'idle';
        slotStates[n].jobStartedAt = null;
        slotStates[n].lastClaimAt = Date.now();
      }
    }
  }

  const slots = Array.from({ length: Math.max(1, options.concurrency) }, (_, i) => slot(i));
  log('info', 'worker_started', { worker, concurrency: options.concurrency, perUser: options.perUser });

  return {
    snapshot: () => ({
      startedAt,
      slots: slotStates.map((s) => ({ ...s })),
      lastClaimOkAt,
      claimErrors,
      recent: [...recent],
      counts: { ...counts },
      ...(deps.breaker || deps.budget ? { judge: { breaker: deps.breaker?.snapshot() ?? null, budget: deps.budget?.stats() ?? null } } : {}),
    }),
    inFlight: () => running.size,
    counts: () => ({ ...counts }),
    async stop(graceMs) {
      stopping = true;
      stopCtl.abort(); // wakes slots paused on the circuit breaker
      for (const wakeUp of [...sleepers]) wakeUp();
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([Promise.all(slots), new Promise<void>((r) => { timer = setTimeout(r, graceMs); })]);
      clearTimeout(timer);
      let released = 0;
      for (const job of running.values()) {
        try {
          if (await store.release(job.id, worker)) released++;
        } catch (e) {
          log('warn', 'release_failed', { job: job.id, error: String(e) });
        }
      }
      log('info', 'worker_stopped', { released, ...counts });
      return { released };
    },
  };
}
