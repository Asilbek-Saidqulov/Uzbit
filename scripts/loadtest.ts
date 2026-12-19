/**
 * Load test for the judging pipeline (Phase 1.7).
 *
 *   createdb uzbit_test
 *   TEST_DATABASE_URL=postgres://user:pw@localhost:5432/uzbit_test npm run loadtest -- --users 100 --phases 60x120,600x30
 *
 * What is REAL here: your migrations on a real PostgreSQL (the schema is dropped and rebuilt, so the database name must
 * contain "test"), the enqueue function, the claim/lease/fencing SQL, the worker (server/worker.ts), job processing, and
 * the Judge0 batch + poll client (server/judge0Backend.ts), driven by simulated people who also poll for status.
 *
 * What is SIMULATED, and therefore not measured:
 *   - Judge0 itself: a fake with a fixed number of run slots and a run time per test (--judge-slots, --run-ms).
 *     Real compile and run speed decides your true capacity; measure it on the real thing before trusting a capacity number.
 *   - The network to Supabase: --db-ms adds a fixed round trip to every worker call.
 *   - Vercel, Supabase Auth, PostgREST and Supabase Realtime are not involved.
 * Everything runs on one machine, so the numbers are pessimistic for the code under test when the machine is small.
 *
 * Options (all optional):
 *   --users N          people who submit                           (100)
 *   --phases SPEC      "ratePerMin x seconds" list, e.g. 60x120,600x30   (first phase = "sustained", the rest "burst")
 *   --tests N          tests per submission (examples + hidden)    (14)
 *   --judge-slots N    runs the fake Judge0 does at once           (8)
 *   --run-ms N         time per test run on the fake Judge0        (300)
 *   --jitter F         +/- fraction of random variation on run-ms  (0.3)
 *   --concurrency N    jobs one worker judges at once              (4)   (same as WORKER_CONCURRENCY)
 *   --per-user N       most running jobs per person                (2)   (same as WORKER_PER_USER)
 *   --workers N        worker processes (simulated in-process)     (1)
 *   --db-ms N          round trip added to each worker->DB call    (30)
 *   --pool N           database connections for the whole test     (20)
 *   --max-runs N       runs one worker keeps at the judge at once  (64)  (same as JUDGE0_MAX_RUNS; 0 = no limit)
 *   --breaker on|off   circuit breaker that pauses claims when the judge fails   (on)
 *   --outage-at S      the fake Judge0 goes down S seconds after the start (off)
 *   --outage-seconds N ...and stays down for N seconds             (0)
 *   --pollers on|off   simulate browsers polling for status        (on)
 *   --drain-seconds N  how long to wait for the queue to empty     (300)
 *   --slo N            sustained-phase p95 total time must be <= N seconds (15)
 *   --drain-slo N      the queue must be empty within N seconds of the last arrival (120)
 *   --json PATH        also write the full result as JSON
 */
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import type { Pool } from 'pg';
import { addUser, freshPool } from '../tests/db/db';
import { pgQueueStore } from '../tests/db/pgStore';
import { getProblem } from '../src/judge/data/problems';
import type { JudgeProblem } from '../src/judge/types';
import { fromBase64, toBase64 } from '../src/judge/engine/proxyRules';
import { createJudgeGuard, guardSettingsFromEnv } from '../server/judgeGuard';
import { silentLogger } from '../server/log';
import type { QueueStore } from '../server/queue';
import { startWorker } from '../server/worker';

/* ------------------------------ options ------------------------------ */

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = 'true';
    else { out[key] = next; i++; }
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
const num = (k: string, d: number) => {
  const v = args[k];
  if (v === undefined) return d;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${k} must be a non-negative number, got "${v}"`);
  return n;
};
const opt = {
  users: num('users', 100),
  tests: num('tests', 14),
  judgeSlots: Math.max(1, num('judge-slots', 8)),
  runMs: num('run-ms', 300),
  jitter: num('jitter', 0.3),
  concurrency: Math.max(1, num('concurrency', 4)),
  perUser: Math.max(1, num('per-user', 2)),
  workers: Math.max(1, num('workers', 1)),
  dbMs: num('db-ms', 30),
  pool: Math.max(5, num('pool', 20)),
  maxRuns: num('max-runs', 64),
  breaker: (args.breaker ?? 'on') !== 'off',
  outageAt: num('outage-at', 0),
  outageSeconds: num('outage-seconds', 0),
  pollers: (args.pollers ?? 'on') !== 'off',
  drainSeconds: num('drain-seconds', 300),
  slo: num('slo', 15),
  drainSlo: num('drain-slo', 120),
  json: args.json,
};
const phases = (args.phases ?? '60x120,600x30').split(',').map((p, i) => {
  const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(p.trim());
  if (!m) throw new Error(`--phases entries look like 60x120 (rate per minute x seconds), got "${p}"`);
  return { name: i === 0 ? 'sustained' : 'burst', ratePerMin: Number(m[1]), seconds: Number(m[2]) };
});

/* ------------------------------ helpers ------------------------------ */

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const now = () => performance.now();

function percentiles(values: number[]): { n: number; p50: number; p95: number; p99: number; max: number } {
  if (!values.length) return { n: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  const s = [...values].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
  return { n: s.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: s[s.length - 1] };
}
const sec = (ms: number) => (ms / 1000).toFixed(2).padStart(7);

/* ------------------------- the fake Judge0 server ------------------------- */

interface FakeJudge0 {
  fetchImpl: typeof fetch;
  calls: { create: number; poll: number; runs: number; refusedWhileDown: number };
  /** While down, every request is answered HTTP 503, like a judge that is unreachable or overloaded. */
  setDown(down: boolean): void;
}

/** Speaks Judge0's batch API (create + poll) with a fixed number of run slots, first come first served. */
function fakeJudge0(answers: Map<string, string>): FakeJudge0 {
  let free = opt.judgeSlots;
  const waiting: (() => void)[] = [];
  const acquire = () => (free > 0 ? (free--, Promise.resolve()) : new Promise<void>((r) => waiting.push(r)));
  const release = () => { const w = waiting.shift(); if (w) w(); else free++; };
  const rows = new Map<string, Record<string, unknown>>();
  const calls = { create: 0, poll: 0, runs: 0, refusedWhileDown: 0 };
  let seq = 0;
  let down = false;

  async function run(token: string, stdinB64: string) {
    await acquire();
    try {
      await sleep(opt.runMs * (1 + (Math.random() * 2 - 1) * opt.jitter));
      const stdin = fromBase64(stdinB64) ?? '';
      calls.runs++;
      rows.set(token, { token, status: { id: 3, description: 'Accepted' }, stdout: toBase64(answers.get(stdin) ?? ''), stderr: null, compile_output: null, time: '0.01', message: null, exit_code: 0 });
    } finally {
      release();
    }
  }
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (down) { calls.refusedWhileDown++; return reply({ error: 'judge is down' }, 503); }
    if (init?.method === 'POST' && url.pathname === '/submissions/batch') {
      calls.create++;
      const body = JSON.parse(String(init.body)) as { submissions: { stdin: string }[] };
      const tokens = body.submissions.map((s) => {
        const token = `tok-${++seq}`;
        rows.set(token, { token, status: { id: 1 } });
        void run(token, s.stdin);
        return { token };
      });
      return reply(tokens, 201);
    }
    if (url.pathname === '/submissions/batch') {
      calls.poll++;
      const tokens = (url.searchParams.get('tokens') ?? '').split(',');
      return reply({ submissions: tokens.map((t) => rows.get(t) ?? { token: t, status: { id: 1 } }) });
    }
    return reply({ error: 'unknown route' }, 404);
  }) as typeof fetch;

  return { fetchImpl, calls, setDown: (d) => { down = d; } };
}

/* ------------------------------ the test ------------------------------ */

interface Rec {
  id: string;
  phase: number;
  userIndex: number;
  enqueuedAt: number; // ms, test clock
  claimedAt?: number;
  doneAt?: number;
  verdict?: string;
  outcome?: string;
}

async function main() {
  const problem = getProblem('ab-sum') as JudgeProblem;
  const hiddenCount = Math.max(0, opt.tests - problem.tests.length);
  const hidden = Array.from({ length: hiddenCount }, (_, i) => ({ input: `${i + 10} ${i + 11}`, output: String(2 * i + 21) }));
  const answers = new Map([...problem.tests, ...hidden].map((t) => [t.input, t.output]));
  const totalTests = problem.tests.length + hidden.length;

  console.log(`Preparing database (${opt.users} users)...`);
  const pool: Pool = await freshPool(opt.pool);
  const userIds: string[] = [];
  for (let i = 0; i < opt.users; i++) userIds.push(await addUser(pool));

  const judge0 = fakeJudge0(answers);
  // The same protection the real worker uses (run budget, circuit breaker, gentle polling), built by the same code.
  const guard = createJudgeGuard(
    { baseUrl: 'http://fake-judge0', headers: {}, kind: 'self-hosted', pollIntervalMs: 400, deadlineMs: 20_000 },
    guardSettingsFromEnv({ JUDGE0_MAX_RUNS: String(opt.maxRuns), JUDGE0_BREAKER: opt.breaker ? 'on' : 'off' }),
    { log: silentLogger, languageId: 92, deps: { fetchImpl: judge0.fetchImpl } }
  );
  const runBatch = guard.runBatch;

  const recs = new Map<string, Rec>();
  const calls = { claimHit: 0, claimEmpty: 0, heartbeat: 0, markChecking: 0, complete: 0, release: 0, retry: 0 };
  const T0 = now();
  const clock = () => now() - T0;

  // The store the worker really uses (pgQueueStore) with a network delay, call counts and timestamps around it.
  const inner = pgQueueStore(pool);
  const store: QueueStore = {
    async claim(w, p) {
      const job = await inner.claim(w, p);
      await sleep(opt.dbMs);
      if (job) { calls.claimHit++; const r = recs.get(job.id); if (r && r.claimedAt === undefined) r.claimedAt = clock(); } else calls.claimEmpty++;
      return job;
    },
    async markChecking(id, w) { calls.markChecking++; const ok = await inner.markChecking(id, w); await sleep(opt.dbMs); return ok; },
    async heartbeat(id, w) { calls.heartbeat++; const ok = await inner.heartbeat(id, w); await sleep(opt.dbMs); return ok; },
    async complete(id, w, r) {
      calls.complete++;
      const ok = await inner.complete(id, w, r);
      await sleep(opt.dbMs);
      const rec = recs.get(id);
      if (ok && rec) { rec.doneAt = clock(); rec.verdict = r.verdict; rec.outcome = r.status; }
      return ok;
    },
    async release(id, w) { calls.release++; const ok = await inner.release(id, w); await sleep(opt.dbMs); return ok; },
    async retry(id, w, info) {
      calls.retry++;
      const r = await inner.retry(id, w, info);
      await sleep(opt.dbMs);
      // 'requeued' means it will be judged again. 'failed' means its retries ran out: the person's submission is over.
      const rec = recs.get(id);
      if (r === 'failed' && rec) { rec.doneAt = clock(); rec.verdict = 'unavailable'; rec.outcome = 'failed'; }
      return r;
    },
  };

  const handles = Array.from({ length: opt.workers }, (_, i) =>
    startWorker(
      { store, hiddenTests: { forProblem: async () => hidden }, runBatch, breaker: guard.breaker, budget: guard.budget, getProblem, languageIds: {}, worker: `load-w${i + 1}`, heartbeatMs: 30_000, log: silentLogger },
      { concurrency: opt.concurrency, perUser: opt.perUser, idleMinMs: 250, idleMaxMs: 2_000 }
    )
  );

  if (opt.outageSeconds > 0) {
    setTimeout(() => { judge0.setDown(true); console.log(`  *** judge DOWN at t=${(clock() / 1000).toFixed(0)}s for ${opt.outageSeconds}s`); }, opt.outageAt * 1000).unref();
    setTimeout(() => { judge0.setDown(false); console.log(`  *** judge back at t=${(clock() / 1000).toFixed(0)}s`); }, (opt.outageAt + opt.outageSeconds) * 1000).unref();
  }

  // Simulated browser: polls for status the way the page does while its realtime channel works (2.5 s queued, 5 s running).
  const pollLatencies: number[] = [];
  let pollQueries = 0;
  async function pollLoop(rec: Rec) {
    let status = 'queued';
    while (!rec.doneAt && status !== 'judged' && status !== 'failed') {
      await sleep(status === 'queued' ? 2500 : 5000);
      const t = now();
      const { rows } = await pool.query('select status, queue_seq from public.attempts where id = $1', [rec.id]);
      pollQueries++;
      status = rows[0]?.status ?? 'queued';
      if (status === 'queued' || status === 'sending' || status === 'checking') {
        await pool.query(`select count(*) from public.attempts where status in ('queued','sending','checking') and priority >= 0 and queue_seq <= $1`, [rows[0].queue_seq]);
        pollQueries++;
      }
      pollLatencies.push(now() - t);
    }
  }

  // Queue depth once a second.
  const series: { t: number; queued: number; running: number; done: number }[] = [];
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      try {
        const { rows } = await pool.query(`select count(*) filter (where status = 'queued')::int as q, count(*) filter (where status in ('sending','checking'))::int as r from public.attempts where status in ('queued','sending','checking')`);
        const done = [...recs.values()].filter((r) => r.doneAt !== undefined).length;
        series.push({ t: clock(), queued: rows[0].q, running: rows[0].r, done });
      } catch { /* a missed sample is fine */ }
      await sleep(1000);
    }
  })();

  // People submitting: random gaps (Poisson arrivals), random person each time.
  console.log(`Running: ${phases.map((p) => `${p.name} ${p.ratePerMin}/min for ${p.seconds}s`).join(', ')}; ${totalTests} tests per submission; fake judge ${opt.judgeSlots} slots x ${opt.runMs} ms.`);
  const cpu0 = process.cpuUsage();
  const phaseWindows: { start: number; end: number }[] = [];
  let rejected = 0;
  let errors = 0;
  const inflightEnqueues: Promise<void>[] = [];
  let lastLog = 0;
  for (let p = 0; p < phases.length; p++) {
    const phase = phases[p];
    const start = clock();
    const end = start + phase.seconds * 1000;
    phaseWindows.push({ start, end });
    while (clock() < end) {
      const gapMs = phase.ratePerMin > 0 ? (-Math.log(1 - Math.random()) / (phase.ratePerMin / 60)) * 1000 : 1000;
      await sleep(Math.min(gapMs, Math.max(0, end - clock())));
      if (phase.ratePerMin <= 0 || clock() >= end) continue;
      const userIndex = Math.floor(Math.random() * userIds.length);
      inflightEnqueues.push(
        (async () => {
          try {
            const { rows } = await pool.query('select id from public.enqueue_attempt($1, $2, $3, $4, $5, $6, $7)', [userIds[userIndex], 'ab-sum', 'python', 'print(1)', 'unavailable', 0, totalTests]);
            const rec: Rec = { id: rows[0].id, phase: p, userIndex, enqueuedAt: clock() };
            recs.set(rec.id, rec);
            if (opt.pollers) void pollLoop(rec);
          } catch (e) {
            if (/Submission limit/.test(String(e))) rejected++; else { errors++; console.error('enqueue error:', String(e).slice(0, 120)); }
          }
        })()
      );
      if (clock() - lastLog > 10_000) {
        lastLog = clock();
        const s = series[series.length - 1];
        console.log(`  t=${(clock() / 1000).toFixed(0).padStart(4)}s [${phase.name}] sent=${recs.size} done=${s?.done ?? 0} queued=${s?.queued ?? 0} running=${s?.running ?? 0}`);
      }
    }
  }
  await Promise.all(inflightEnqueues);
  const lastArrival = clock();

  // Wait for the queue to empty.
  const deadline = lastArrival + opt.drainSeconds * 1000;
  while ([...recs.values()].some((r) => r.doneAt === undefined) && clock() < deadline) {
    await sleep(500);
    if (clock() - lastLog > 10_000) {
      lastLog = clock();
      const s = series[series.length - 1];
      console.log(`  t=${(clock() / 1000).toFixed(0).padStart(4)}s [draining] done=${s?.done ?? 0}/${recs.size} queued=${s?.queued ?? 0} running=${s?.running ?? 0}`);
    }
  }
  const emptiedAt = [...recs.values()].some((r) => r.doneAt === undefined) ? null : Math.max(lastArrival, ...[...recs.values()].map((r) => r.doneAt ?? 0));
  const wall = clock();
  const cpu = process.cpuUsage(cpu0);
  sampling = false;
  await sampler;
  const stopped = await Promise.all(handles.map((h) => h.stop(5000)));
  const breakerEnd = guard.breaker?.snapshot();
  guard.breaker?.stop();
  const budgetEnd = guard.budget?.stats();

  /* ------------------------------ report ------------------------------ */

  const all = [...recs.values()];
  const finished = all.filter((r) => r.doneAt !== undefined && r.claimedAt !== undefined);
  const unfinished = all.length - all.filter((r) => r.doneAt !== undefined).length;
  const wait = (r: Rec) => (r.claimedAt ?? 0) - r.enqueuedAt;
  const judgeTime = (r: Rec) => (r.doneAt ?? 0) - (r.claimedAt ?? 0);
  const total = (r: Rec) => (r.doneAt ?? 0) - r.enqueuedAt;

  console.log('\n================ RESULT ================');
  console.log(`Submissions sent: ${all.length}   finished: ${all.length - unfinished}   still waiting at end: ${unfinished}   refused by per-person limit: ${rejected}   enqueue errors: ${errors}`);
  const verdicts = new Map<string, number>();
  for (const r of finished) verdicts.set(`${r.outcome}/${r.verdict}`, (verdicts.get(`${r.outcome}/${r.verdict}`) ?? 0) + 1);
  console.log(`Outcomes: ${[...verdicts].map(([k, v]) => `${k}=${v}`).join(', ') || 'none'}   (every one should be judged/accepted)`);
  console.log(`Judge trouble: ${calls.retry} hand-backs for a retry (each one was judged later unless listed as failed above); breaker ${opt.breaker ? `opened ${breakerEnd?.opened ?? 0}x, ${breakerEnd?.probes ?? 0} probes` : 'off'}; fake judge refused ${judge0.calls.refusedWhileDown} requests while down; room still reserved at the end: ${budgetEnd?.inUse ?? 'n/a'}`);

  console.log('\nTimes in seconds (wait = in queue before a worker took it; judge = worker busy; total = what the person waits)');
  console.log('phase        arrived   p50 total  p95 total  p99 total  max total |  p95 wait  p95 judge | done/min in window');
  const phaseRows: Record<string, unknown>[] = [];
  for (let p = 0; p < phases.length; p++) {
    const mine = finished.filter((r) => r.phase === p);
    const tot = percentiles(mine.map(total));
    const w = percentiles(mine.map(wait));
    const j = percentiles(mine.map(judgeTime));
    const win = phaseWindows[p];
    const completedInWindow = finished.filter((r) => (r.doneAt ?? 0) >= win.start && (r.doneAt ?? 0) < win.end).length;
    const perMin = completedInWindow / ((win.end - win.start) / 60_000);
    console.log(`${`${phases[p].name} ${phases[p].ratePerMin}/m`.padEnd(14)}${String(all.filter((r) => r.phase === p).length).padStart(6)} ${sec(tot.p50)}  ${sec(tot.p95)}  ${sec(tot.p99)}  ${sec(tot.max)} | ${sec(w.p95)}  ${sec(j.p95)} | ${perMin.toFixed(1)}`);
    phaseRows.push({ phase: phases[p].name, ratePerMin: phases[p].ratePerMin, arrived: all.filter((r) => r.phase === p).length, total: tot, wait: w, judge: j, completedPerMinInWindow: perMin });
  }

  const peakQueue = Math.max(0, ...series.map((s) => s.queued));
  const peakRunning = Math.max(0, ...series.map((s) => s.running));
  const drainSeconds = emptiedAt === null ? null : (emptiedAt - lastArrival) / 1000;
  console.log(`\nQueue: peak waiting ${peakQueue}, peak running ${peakRunning}; ${drainSeconds === null ? `NOT empty after ${opt.drainSeconds}s` : `empty ${drainSeconds.toFixed(1)}s after the last arrival`}`);

  const secs = wall / 1000;
  const dbCalls = calls.claimHit + calls.claimEmpty + calls.heartbeat + calls.markChecking + calls.complete + calls.release + calls.retry;
  console.log(`\nWorker -> database calls: ${dbCalls} total = ${(dbCalls / secs).toFixed(1)}/s on average (${calls.claimHit} claims that got a job, ${calls.claimEmpty} empty claims, ${calls.markChecking} markChecking, ${calls.heartbeat} heartbeats, ${calls.complete} completes, ${calls.release} releases, ${calls.retry} retries)`);
  console.log(`Judge0 requests: ${judge0.calls.create} batch creates + ${judge0.calls.poll} batch polls = ${((judge0.calls.create + judge0.calls.poll) / Math.max(1, finished.length)).toFixed(1)} per submission (this is what a per-request plan such as RapidAPI bills); ${judge0.calls.runs} test runs`);
  if (opt.pollers) {
    const pl = percentiles(pollLatencies);
    console.log(`Simulated browser status checks: ${pollQueries} queries (${(pollQueries / secs).toFixed(1)}/s), latency p50 ${(pl.p50).toFixed(0)} ms, p95 ${pl.p95.toFixed(0)} ms, max ${pl.max.toFixed(0)} ms`);
  }
  console.log(`Load-test process CPU: ${((100 * (cpu.user + cpu.system)) / 1000 / wall).toFixed(0)}% of one core (the database is separate and not included); ${stopped.reduce((a, s) => a + s.released, 0)} jobs handed back at shutdown`);

  // Fairness: with perUser = N nobody should have more than N running at once. Sampled in SQL by the db tests; here: who waited longest.
  const sustained = finished.filter((r) => r.phase === 0);
  const sustainedP95 = percentiles(sustained.map(total)).p95 / 1000;
  const checks = [
    { name: 'nothing lost or stuck', ok: unfinished === 0 && errors === 0 },
    { name: 'every result was judged and accepted', ok: finished.every((r) => r.outcome === 'judged' && r.verdict === 'accepted') },
    { name: `sustained phase p95 total <= ${opt.slo}s (was ${sustainedP95.toFixed(2)}s)`, ok: sustained.length > 0 && sustainedP95 <= opt.slo },
    { name: `queue empty within ${opt.drainSlo}s of the last arrival (was ${drainSeconds === null ? 'never' : `${drainSeconds.toFixed(1)}s`})`, ok: drainSeconds !== null && drainSeconds <= opt.drainSlo },
  ];
  console.log('\nChecks');
  for (const c of checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);

  if (opt.json) {
    writeFileSync(opt.json, JSON.stringify({ options: opt, phases: phaseRows, peakQueue, peakRunning, drainSeconds, dbCalls: calls, judge0: judge0.calls, series, checks }, null, 2));
    console.log(`\nFull result written to ${opt.json}`);
  }
  await pool.end();
  process.exit(checks.every((c) => c.ok) ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
