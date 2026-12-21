/**
 * The judge worker: a long-running process that takes submissions off the queue and judges them.
 *
 *   npm run worker
 *
 * Needs SUPABASE_URL (or VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY, and a judge (see server/config.ts).
 * Optional: WORKER_CONCURRENCY (default 4), WORKER_PER_USER (default 2), WORKER_NAME.
 * Judge protection (run budget, circuit breaker, polling): JUDGE0_MAX_RUNS and friends, see server/judgeGuard.ts.
 */
import { hostname } from 'node:os';
import { createProblemCatalog } from '../src/judge/catalog/problemCatalog';
import { PROBLEMS } from '../src/judge/data/problems';
import { languageIdFor } from '../src/judge/engine/serverJudge';
import { judge0ConfigFromEnv, languageIdsFromEnv, supabaseFromEnv } from './config';
import { createHiddenTestsLoader } from './hiddenTests';
import { thresholdsFromEnv } from './health';
import { createHealthMonitor } from './healthMonitor';
import { startHealthServer } from './healthServer';
import { createJudgeGuard, guardSettingsFromEnv } from './judgeGuard';
import { createJudgeInfo } from './judgeInfo';
import { consoleLogger as log } from './log';
import { restQueueStats } from './queueStats';
import { restCatalogSource } from './catalogSource';
import { restQueueStore } from './queue';
import { createRest } from './supabaseRest';
import { startWorker } from './worker';

const env = process.env;
const supabase = supabaseFromEnv(env);
const judge = judge0ConfigFromEnv(env);
if (!supabase || !judge) {
  log('error', 'not_configured', {
    missing: [!supabase && 'SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY', !judge && 'JUDGE0_URL (or JUDGE0_RAPIDAPI_HOST + JUDGE0_RAPIDAPI_KEY)'].filter(Boolean),
  });
  process.exit(1);
}

const int = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? Number(v) : d);
const worker = env.WORKER_NAME?.trim() || `${hostname()}-${process.pid}`;
const rest = createRest(supabase.url, supabase.serviceKey);

const languageIds = languageIdsFromEnv(env);
const guardSettings = guardSettingsFromEnv(env);
const guard = createJudgeGuard(judge, guardSettings, { log, languageId: languageIdFor('python', languageIds) ?? 92 });
log('info', 'judge_guard', {
  maxRuns: guardSettings.maxRuns || 'unlimited',
  breaker: guardSettings.breakerEnabled ? guardSettings.breaker : 'off',
  abandonHoldMs: guardSettings.abandonHoldMs,
  pollMaxMs: guardSettings.pollMaxMs,
});

// Problems come from the database; the built-in ones are the fallback (see src/judge/catalog/problemCatalog.ts).
const catalog = createProblemCatalog({ source: restCatalogSource(rest), fallback: PROBLEMS, log });

const handle = startWorker(
  {
    store: restQueueStore(rest),
    hiddenTests: createHiddenTestsLoader(rest),
    runBatch: guard.runBatch,
    breaker: guard.breaker,
    budget: guard.budget,
    getProblem: (id) => catalog.get(id),
    languageIds,
    worker,
    judgeInfo: createJudgeInfo(judge, { worker, env }),
    heartbeatMs: int(env.WORKER_HEARTBEAT_MS, 30_000),
    log,
  },
  { concurrency: int(env.WORKER_CONCURRENCY, 4), perUser: int(env.WORKER_PER_USER, 2), idleMinMs: 250, idleMaxMs: 2_000 }
);

log('info', 'judge_backend', { kind: judge.kind, baseUrl: judge.baseUrl });
setInterval(() => {
  const judgeSide = handle.snapshot().judge;
  log('info', 'worker_stats', { inFlight: handle.inFlight(), ...handle.counts(), runs: judgeSide?.budget ?? undefined, breaker: judgeSide?.breaker?.state });
}, 60_000).unref();

// Health: /healthz answers from facts (see server/health.ts). Render and most hosts give the port in PORT.
const queueStats = restQueueStats(rest);
const port = int(env.PORT, 3000);
const thresholds = thresholdsFromEnv(env);
startHealthServer({ snapshot: handle.snapshot, stats: queueStats, token: env.HEALTH_TOKEN?.trim() || undefined, thresholds }, port);
log('info', 'health_listening', { port, details: env.HEALTH_TOKEN?.trim() ? 'with token' : 'status only (set HEALTH_TOKEN for details)' });

// Once a minute: log the queue numbers, and say so loudly whenever health changes.
const monitor = createHealthMonitor({ snapshot: handle.snapshot, stats: queueStats, thresholds, log });
setInterval(() => { void monitor(); }, 60_000).unref();

let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    log('info', 'shutdown', { signal });
    handle.stop(int(env.WORKER_GRACE_MS, 20_000)).finally(() => { guard.breaker?.stop(); process.exit(0); });
  });
}
