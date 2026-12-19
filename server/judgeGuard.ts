import type { Judge0Config } from './config';
import { createJudgeBreaker, DEFAULT_BREAKER, type BreakerOptions, type JudgeBreaker } from './judgeBreaker';
import { createJudge0Runner, createJudgeProbe, type Judge0Runner, type RunnerDeps } from './judge0Backend';
import type { Logger } from './log';
import { createRunBudget, type RunBudget } from './runBudget';

/**
 * Everything that protects the judge from this worker, and this worker from the judge:
 *
 *   a run budget      at most `maxRuns` test runs at Judge0 at once, so batches finish within the deadline
 *   a circuit breaker stop claiming submissions while the judge is failing; resume when a probe succeeds
 *   slower polling    fewer requests while a batch takes long
 *
 * Environment (all optional):
 *   JUDGE0_MAX_RUNS            default 64; 0 turns the budget off. Per worker process: with 2 workers, give each half.
 *   JUDGE0_ABANDON_HOLD_MS     default 30000. How long an abandoned batch's room stays reserved.
 *   JUDGE0_POLL_MAX_MS         default 2000. Polling slows down to this while a batch takes long.
 *   JUDGE0_BREAKER             "off" turns the circuit breaker off.
 *   JUDGE0_BREAKER_FAILURES    default 3. Failed batches in a row before the breaker opens.
 *   JUDGE0_PROBE_MIN_MS / JUDGE0_PROBE_MAX_MS   default 1000 / 30000. Delay between probes while open (doubles).
 */
export interface GuardSettings {
  /** 0 = no budget. */
  maxRuns: number;
  abandonHoldMs: number;
  pollMaxMs: number;
  breakerEnabled: boolean;
  breaker: BreakerOptions;
}

type Env = Record<string, string | undefined>;
const int = (v: string | undefined, d: number, min = 0) => (v && /^\d+$/.test(v.trim()) ? Math.max(min, Number(v.trim())) : d);

export function guardSettingsFromEnv(e: Env): GuardSettings {
  return {
    maxRuns: int(e.JUDGE0_MAX_RUNS, 64),
    abandonHoldMs: int(e.JUDGE0_ABANDON_HOLD_MS, 30_000),
    pollMaxMs: int(e.JUDGE0_POLL_MAX_MS, 2_000, 1),
    breakerEnabled: (e.JUDGE0_BREAKER ?? '').trim().toLowerCase() !== 'off',
    breaker: {
      failureThreshold: int(e.JUDGE0_BREAKER_FAILURES, DEFAULT_BREAKER.failureThreshold, 1),
      probeMinMs: int(e.JUDGE0_PROBE_MIN_MS, DEFAULT_BREAKER.probeMinMs, 1),
      probeMaxMs: int(e.JUDGE0_PROBE_MAX_MS, DEFAULT_BREAKER.probeMaxMs, 1),
    },
  };
}

export interface JudgeGuard {
  /** The runner to give the worker: budgeted, polling gently, reporting to the breaker. */
  runBatch: Judge0Runner;
  budget: RunBudget | undefined;
  breaker: JudgeBreaker | undefined;
}

/**
 * Builds the guarded runner. `languageId` is only used by the breaker's probe (any valid id will do).
 * `deps` lets tests supply a fake fetch, sleep and clock.
 */
export function createJudgeGuard(
  config: Judge0Config,
  settings: GuardSettings,
  options: { log: Logger; languageId: number; deps?: Pick<RunnerDeps, 'fetchImpl' | 'sleep' | 'now'>; probeDeadlineMs?: number }
): JudgeGuard {
  const budget = settings.maxRuns > 0 ? createRunBudget(settings.maxRuns) : undefined;

  // The probe uses its own runner: no budget (it must never wait for room) and no breaker (it must not report to itself).
  const probeRunner = createJudge0Runner({ ...config, deadlineMs: Math.min(config.deadlineMs, options.probeDeadlineMs ?? 10_000) }, { ...options.deps, pollMaxMs: settings.pollMaxMs });
  const breaker = settings.breakerEnabled
    ? createJudgeBreaker({ probe: createJudgeProbe(probeRunner, options.languageId), log: options.log }, settings.breaker)
    : undefined;

  const runBatch = createJudge0Runner(config, { ...options.deps, budget, breaker, abandonHoldMs: settings.abandonHoldMs, pollMaxMs: settings.pollMaxMs });
  return { runBatch, budget, breaker };
}
