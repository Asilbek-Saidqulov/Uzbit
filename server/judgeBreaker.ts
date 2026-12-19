import type { Logger } from './log';

/**
 * Stops the worker taking submissions while the judge is failing, and starts again when it recovers.
 *
 * Without it, a Judge0 outage turns into a storm: every slot claims a job, waits out the full deadline, hands the job
 * back, and claims the next one, using up each person's retries for nothing and billing a request on every poll.
 *
 *   closed     normal. Failures are counted; `failureThreshold` in a row open the breaker. Any success resets the count.
 *   open       no new submissions are claimed. One probe (a cheap request to the judge) runs after a delay that doubles
 *              from `probeMinMs` to `probeMaxMs`. A successful probe moves to half_open.
 *   half_open  work resumes, but a single failure opens the breaker again at once. The first success closes it.
 *
 * The runner reports results (success / failure); the worker's slots wait on ready() before claiming.
 */

export type BreakerState = 'closed' | 'open' | 'half_open';

export interface BreakerSnapshot {
  state: BreakerState;
  /** When the breaker last opened, while open or half-open. */
  openSince: number | null;
  /** Consecutive failures counted so far (closed state). */
  failures: number;
  lastReason: string | null;
  /** How many times the breaker has opened since the process started. */
  opened: number;
  /** Probes made while open, since the process started. */
  probes: number;
}

export interface JudgeBreaker {
  /** Resolves true when work may be claimed (at once unless open). Resolves false if `signal` aborts first, or on stop(). */
  ready(signal?: AbortSignal): Promise<boolean>;
  success(): void;
  failure(reason: string): void;
  snapshot(): BreakerSnapshot;
  /** Cancels the probe timer and releases everyone waiting in ready() with false. */
  stop(): void;
}

export interface BreakerOptions {
  failureThreshold: number;
  probeMinMs: number;
  probeMaxMs: number;
}

export const DEFAULT_BREAKER: BreakerOptions = { failureThreshold: 3, probeMinMs: 1_000, probeMaxMs: 30_000 };

export interface BreakerDeps {
  /** True when the judge answers. Must not throw (a throw counts as "down"). */
  probe: () => Promise<boolean>;
  log: Logger;
  now?: () => number;
  /** Waits `ms`, ending early if stopped. Injected so tests need no real time. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** 0..1, for jitter on the probe delay. */
  random?: () => number;
}

const realSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    timer.unref?.();
    signal.addEventListener('abort', done, { once: true });
  });

export function createJudgeBreaker(deps: BreakerDeps, options: Partial<BreakerOptions> = {}): JudgeBreaker {
  const opt = { ...DEFAULT_BREAKER, ...options };
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? realSleep;
  const random = deps.random ?? Math.random;
  const stopCtl = new AbortController();

  let state: BreakerState = 'closed';
  let failures = 0;
  let openSince: number | null = null;
  let lastReason: string | null = null;
  let opened = 0;
  let probes = 0;
  let proberRunning = false;
  let waiters: ((ok: boolean) => void)[] = [];

  const releaseWaiters = (ok: boolean) => {
    const all = waiters;
    waiters = [];
    for (const w of all) w(ok);
  };

  function open(reason: string) {
    if (stopCtl.signal.aborted) return;
    const was = state;
    state = 'open';
    failures = 0;
    lastReason = reason;
    if (was === 'closed') { openSince = now(); opened++; }
    if (was !== 'open') deps.log('error', 'judge_breaker_opened', { reason, from: was, probeMinMs: opt.probeMinMs });
    if (!proberRunning) void runProber();
  }

  async function runProber() {
    proberRunning = true;
    let delay = opt.probeMinMs;
    try {
      while (state === 'open' && !stopCtl.signal.aborted) {
        // Up to 20% jitter, so several workers do not probe in step.
        await sleep(Math.round(delay * (1 + 0.2 * random())), stopCtl.signal);
        if (state !== 'open' || stopCtl.signal.aborted) break;
        probes++;
        let up = false;
        try { up = await deps.probe(); } catch { up = false; }
        if (up) {
          state = 'half_open';
          deps.log('info', 'judge_breaker_half_open', { downS: openSince === null ? null : Math.round((now() - openSince) / 1000), probes });
          releaseWaiters(true);
          break;
        }
        deps.log('warn', 'judge_breaker_probe_failed', { nextInMs: Math.min(delay * 2, opt.probeMaxMs) });
        delay = Math.min(delay * 2, opt.probeMaxMs);
      }
    } finally {
      proberRunning = false;
    }
  }

  return {
    ready(signal) {
      if (state !== 'open') return Promise.resolve(!stopCtl.signal.aborted);
      if (stopCtl.signal.aborted || signal?.aborted) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        const finish = (ok: boolean) => { signal?.removeEventListener('abort', onAbort); resolve(ok); };
        const onAbort = () => {
          waiters = waiters.filter((w) => w !== finish);
          finish(false);
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        waiters.push(finish);
      });
    },
    success() {
      failures = 0;
      if (state === 'half_open') {
        state = 'closed';
        deps.log('info', 'judge_breaker_closed', { downS: openSince === null ? null : Math.round((now() - openSince) / 1000) });
        openSince = null;
      }
    },
    failure(reason) {
      lastReason = reason;
      if (state === 'half_open') return open(reason); // the first job after recovery failed: back to open at once
      if (state === 'open') return; // already open; jobs that were in flight when it opened report in late
      if (++failures >= opt.failureThreshold) open(reason);
    },
    snapshot: () => ({ state, openSince: state === 'closed' ? null : openSince, failures, lastReason, opened, probes }),
    stop() {
      stopCtl.abort();
      releaseWaiters(false);
    },
  };
}
