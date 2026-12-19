import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Judge0Config } from '../../server/config.ts';
import { createJudgeGuard, guardSettingsFromEnv } from '../../server/judgeGuard.ts';
import { createJudge0Runner, createJudgeProbe, JudgeRejected, pollDelayMs, type Judge0Runner } from '../../server/judge0Backend.ts';
import { createRunBudget } from '../../server/runBudget.ts';
import { silentLogger } from '../../server/log.ts';
import { toBase64 } from '../../src/judge/engine/proxyRules.ts';
import type { Judge0Job } from '../../src/judge/engine/serverJudge.ts';

const cfg: Judge0Config = { kind: 'self-hosted', baseUrl: 'http://judge', headers: {}, pollIntervalMs: 30, deadlineMs: 100 };
const jobs = (n: number): Judge0Job[] => Array.from({ length: n }, (_, i) => ({ source_code: 'x', language_id: 92, stdin: String(i) }) as Judge0Job);
const tick = () => new Promise<void>((r) => setImmediate(r));
const settle = async () => { for (let i = 0; i < 10; i++) await tick(); };

/** A fake Judge0. Each batch finishes after `pollsToFinish` polls; `status` / `failCreate` / `failPoll` shape the answers. */
function fakeJudge(opts: { pollsToFinish?: number; resultStatus?: number; createStatus?: number; throwOnCreate?: boolean; pollStatus?: number; throwOnPoll?: boolean; hold?: Promise<void> } = {}) {
  const log = { creates: 0, polls: 0, createdJobs: 0 };
  const batches = new Map<string, { polls: number; size: number }>();
  let n = 0;
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (init?.method === 'POST') {
      log.creates++;
      if (opts.throwOnCreate) throw new Error('connection refused');
      if (opts.createStatus && opts.createStatus !== 201) return reply({ error: 'no' }, opts.createStatus);
      const size = JSON.parse(String(init.body)).submissions.length as number;
      log.createdJobs += size;
      const tokens = Array.from({ length: size }, () => `t${++n}`);
      batches.set(tokens.join(','), { polls: 0, size });
      return reply(tokens.map((token) => ({ token })), 201);
    }
    log.polls++;
    if (opts.throwOnPoll) throw new Error('connection reset');
    if (opts.pollStatus && opts.pollStatus !== 200) return reply({}, opts.pollStatus);
    if (opts.hold) await opts.hold;
    const key = url.searchParams.get('tokens')!;
    const batch = batches.get(key)!;
    batch.polls++;
    const done = batch.polls >= (opts.pollsToFinish ?? 1);
    return reply({ submissions: key.split(',').map((token) => ({ token, status: { id: done ? (opts.resultStatus ?? 3) : 2 }, stdout: toBase64('ok'), time: '0.01', exit_code: 0 })) });
  }) as typeof fetch;
  return { fetchImpl, log };
}

/** Time that only moves when something sleeps, so deadlines can be tested without waiting. */
function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => { t += ms; await Promise.resolve(); }, at: () => t };
}

const reports = () => {
  const r = { success: 0, failures: [] as string[] };
  return { r, breaker: { success: () => { r.success++; }, failure: (why: string) => { r.failures.push(why); } } };
};

/* ---------- polling pace ---------- */

test('polling starts at the base pace, then slows down to a ceiling', () => {
  assert.deepEqual(Array.from({ length: 10 }, (_, k) => pollDelayMs(k, 400, 2000)), [400, 400, 400, 600, 900, 1350, 2000, 2000, 2000, 2000]);
  assert.equal(pollDelayMs(20, 3000, 2000), 3000, 'a base slower than the ceiling is never sped up');
});

test('the runner sleeps by that schedule between polls', async () => {
  const c = clock();
  const sleeps: number[] = [];
  const j = fakeJudge({ pollsToFinish: 5 });
  const run = createJudge0Runner({ ...cfg, pollIntervalMs: 400, deadlineMs: 60_000 }, { fetchImpl: j.fetchImpl, now: c.now, sleep: async (ms) => { sleeps.push(ms); await c.sleep(ms); } });
  assert.ok(await run(jobs(2)));
  assert.deepEqual(sleeps, [400, 400, 400, 600, 900]);
  assert.equal(j.log.polls, 5);
});

/* ---------- the budget ---------- */

test('only as many runs as the budget allows are at the judge at once; the rest wait their turn', async () => {
  let open!: () => void;
  const hold = new Promise<void>((r) => { open = r; });
  const j = fakeJudge({ hold });
  const budget = createRunBudget(4);
  const run = createJudge0Runner({ ...cfg, deadlineMs: 60_000 }, { fetchImpl: j.fetchImpl, budget, sleep: async () => {} });
  const results = [run(jobs(2)), run(jobs(2)), run(jobs(2))];
  await settle();
  assert.equal(j.log.creates, 2, 'two batches of two fill a budget of four; the third waits');
  assert.deepEqual(budget.stats(), { capacity: 4, inUse: 4, waiting: 1 });
  open();
  assert.ok((await Promise.all(results)).every((r) => r?.length === 2));
  assert.equal(j.log.creates, 3);
  assert.equal(budget.stats().inUse, 0, 'every batch gave its room back');
});

test('waiting for room does not use up the batch\'s deadline', async () => {
  const c = clock();
  const j = fakeJudge({ pollsToFinish: 3 });
  const budget = createRunBudget(2);
  // The deadline is 100 and each batch needs 3 polls of 30 = 90. Two in a row take 180 in total.
  const run = createJudge0Runner(cfg, { fetchImpl: j.fetchImpl, budget, now: c.now, sleep: c.sleep });
  const [a, b] = await Promise.all([run(jobs(2)), run(jobs(2))]);
  assert.ok(a && b, 'the second batch had its own full deadline, counted from when it was sent');
  assert.ok(c.at() >= 180);
});

test('room is given back at once after a success and after a refusal to take the batch', async () => {
  const budget = createRunBudget(4);
  assert.ok(await createJudge0Runner(cfg, { fetchImpl: fakeJudge().fetchImpl, budget, sleep: async () => {} })(jobs(3)));
  assert.equal(budget.stats().inUse, 0);
  assert.equal(await createJudge0Runner(cfg, { fetchImpl: fakeJudge({ createStatus: 503 }).fetchImpl, budget, sleep: async () => {} })(jobs(3)), null);
  assert.equal(budget.stats().inUse, 0, 'nothing was sent, so nothing is held');
});

test('a batch that was sent and then given up on keeps its room for a while, because the judge may still be running it', async () => {
  const budget = createRunBudget(4);
  const c = clock();
  const run = createJudge0Runner(cfg, { fetchImpl: fakeJudge({ pollsToFinish: 1000 }).fetchImpl, budget, now: c.now, sleep: c.sleep, abandonHoldMs: 40 });
  assert.equal(await run(jobs(3)), null, 'the deadline passed');
  assert.equal(budget.stats().inUse, 3, 'still reserved');
  await new Promise((r) => setTimeout(r, 120)); // the hold timer is unref'd, so an ordinary timer keeps the test alive
  assert.equal(budget.stats().inUse, 0);
});

test('a job taken away while waiting for room sends nothing and says nothing about the judge', async () => {
  const budget = createRunBudget(2);
  const held = (await budget.acquire(2))!;
  const j = fakeJudge();
  const { r, breaker } = reports();
  const ctl = new AbortController();
  const run = createJudge0Runner(cfg, { fetchImpl: j.fetchImpl, budget, breaker, sleep: async () => {} });
  const pending = run(jobs(2), { signal: ctl.signal });
  await settle();
  ctl.abort();
  assert.equal(await pending, null);
  assert.deepEqual({ creates: j.log.creates, success: r.success, failures: r.failures.length }, { creates: 0, success: 0, failures: 0 });
  assert.equal(budget.stats().waiting, 0);
  held.release();
});

/* ---------- what counts as the judge being sick ---------- */

test('a batch that finishes reports success once, whatever the verdicts were', async () => {
  const { r, breaker } = reports();
  assert.ok(await createJudge0Runner(cfg, { fetchImpl: fakeJudge({ resultStatus: 4 }).fetchImpl, breaker, sleep: async () => {} })(jobs(2)));
  assert.deepEqual(r, { success: 1, failures: [] });
});

test('every run ending in Internal Error means a broken sandbox, which is reported as a failure', async () => {
  const { r, breaker } = reports();
  const out = await createJudge0Runner(cfg, { fetchImpl: fakeJudge({ resultStatus: 13 }).fetchImpl, breaker, sleep: async () => {} })(jobs(3));
  assert.equal(out?.length, 3, 'the results are still returned');
  assert.equal(r.success, 0);
  assert.match(r.failures[0], /Internal Error/);
});

test('unreachable, erroring, unreadable and too-slow judges are failures, and the runner answers null', async () => {
  const cases: [string, Parameters<typeof fakeJudge>[0], RegExp][] = [
    ['connection refused on create', { throwOnCreate: true }, /could not reach/],
    ['HTTP 503 on create', { createStatus: 503 }, /HTTP 503/],
    ['HTTP 429 on create', { createStatus: 429 }, /HTTP 429/],
    ['HTTP 401 on create', { createStatus: 401 }, /HTTP 401/],
    ['connection reset while polling', { throwOnPoll: true }, /could not reach/],
    ['HTTP 502 while polling', { pollStatus: 502 }, /HTTP 502/],
    ['never finishes', { pollsToFinish: 10_000 }, /did not finish/],
  ];
  for (const [name, opts, why] of cases) {
    const { r, breaker } = reports();
    const c = clock();
    const out = await createJudge0Runner(cfg, { fetchImpl: fakeJudge(opts).fetchImpl, breaker, now: c.now, sleep: c.sleep, abandonHoldMs: 0 })(jobs(2));
    assert.equal(out, null, name);
    assert.equal(r.failures.length, 1, name);
    assert.match(r.failures[0], why, name);
    assert.equal(r.success, 0, name);
  }
});

test('a request the judge refuses for good is not a sick judge: it throws JudgeRejected and counts as a success', async () => {
  for (const status of [400, 413, 422]) {
    const { r, breaker } = reports();
    const budget = createRunBudget(4);
    await assert.rejects(
      createJudge0Runner(cfg, { fetchImpl: fakeJudge({ createStatus: status }).fetchImpl, breaker, budget, sleep: async () => {} })(jobs(2)),
      (e: unknown) => e instanceof JudgeRejected && e.status === status
    );
    assert.deepEqual(r, { success: 1, failures: [] });
    assert.equal(budget.stats().inUse, 0);
  }
});

test('a job taken away mid-batch stops polling and says nothing about the judge', async () => {
  const { r, breaker } = reports();
  const j = fakeJudge({ pollsToFinish: 100 });
  const out = await createJudge0Runner(cfg, { fetchImpl: j.fetchImpl, breaker, sleep: async () => {}, abandonHoldMs: 0 })(jobs(2), { shouldStop: () => true });
  assert.equal(out, null);
  assert.equal(j.log.polls, 0);
  assert.deepEqual(r, { success: 0, failures: [] });
});

test('onAccepted is called once the judge has taken the batch, and not when it refused it', async () => {
  let accepted = 0;
  await createJudge0Runner(cfg, { fetchImpl: fakeJudge().fetchImpl, sleep: async () => {} })(jobs(1), { onAccepted: () => { accepted++; } });
  await createJudge0Runner(cfg, { fetchImpl: fakeJudge({ createStatus: 500 }).fetchImpl, sleep: async () => {} })(jobs(1), { onAccepted: () => { accepted++; } });
  assert.equal(accepted, 1);
});

/* ---------- the probe ---------- */

const answering = (out: unknown[] | null | Error): Judge0Runner => async () => { if (out instanceof Error) throw out; return out; };

test('the probe says up for any finished run except Internal Error, and for a judge that refuses the request', async () => {
  for (const id of [3, 4, 5, 6, 11, 14]) assert.equal(await createJudgeProbe(answering([{ status: { id } }]), 92)(), true, `status ${id}`);
  assert.equal(await createJudgeProbe(answering([{ status: { id: 13 } }]), 92)(), false, 'Internal Error');
  assert.equal(await createJudgeProbe(answering([{ status: { id: 2 } }]), 92)(), false, 'unfinished');
  assert.equal(await createJudgeProbe(answering(null), 92)(), false, 'unreachable');
  assert.equal(await createJudgeProbe(answering([]), 92)(), false, 'empty');
  assert.equal(await createJudgeProbe(answering(new JudgeRejected(422, 'no')), 92)(), true, 'a refusal proves the judge is alive');
  assert.equal(await createJudgeProbe(answering(new Error('boom')), 92)(), false);
});

test('the probe runs one tiny program with the language id it was given', async () => {
  let seen: Judge0Job[] = [];
  await createJudgeProbe(async (j) => { seen = j; return [{ status: { id: 3 } }]; }, 71)();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].language_id, 71);
});

/* ---------- settings and wiring ---------- */

test('guard settings: sensible defaults, overrides, and junk ignored', () => {
  assert.deepEqual(guardSettingsFromEnv({}), { maxRuns: 64, abandonHoldMs: 30_000, pollMaxMs: 2_000, breakerEnabled: true, breaker: { failureThreshold: 3, probeMinMs: 1_000, probeMaxMs: 30_000 } });
  const s = guardSettingsFromEnv({ JUDGE0_MAX_RUNS: '24', JUDGE0_ABANDON_HOLD_MS: '5000', JUDGE0_POLL_MAX_MS: '1500', JUDGE0_BREAKER: 'OFF', JUDGE0_BREAKER_FAILURES: '5', JUDGE0_PROBE_MIN_MS: '500', JUDGE0_PROBE_MAX_MS: '10000' });
  assert.deepEqual(s, { maxRuns: 24, abandonHoldMs: 5000, pollMaxMs: 1500, breakerEnabled: false, breaker: { failureThreshold: 5, probeMinMs: 500, probeMaxMs: 10_000 } });
  const junk = guardSettingsFromEnv({ JUDGE0_MAX_RUNS: 'lots', JUDGE0_BREAKER_FAILURES: '0', JUDGE0_POLL_MAX_MS: '-4', JUDGE0_PROBE_MIN_MS: '' });
  assert.equal(junk.maxRuns, 64);
  assert.equal(junk.breaker.failureThreshold, 1, 'at least one failure must be needed');
  assert.equal(junk.pollMaxMs, 2000);
  assert.equal(junk.breaker.probeMinMs, 1000);
  assert.equal(guardSettingsFromEnv({ JUDGE0_MAX_RUNS: '0' }).maxRuns, 0, '0 turns the budget off');
});

test('the guard can leave out the budget and the breaker', () => {
  const g = createJudgeGuard(cfg, guardSettingsFromEnv({ JUDGE0_MAX_RUNS: '0', JUDGE0_BREAKER: 'off' }), { log: silentLogger, languageId: 92 });
  assert.equal(g.budget, undefined);
  assert.equal(g.breaker, undefined);
  assert.equal(typeof g.runBatch, 'function');
});

test('the guarded runner works end to end, and its probe does not need room in the budget', async () => {
  const j = fakeJudge();
  const settings = guardSettingsFromEnv({ JUDGE0_MAX_RUNS: '1', JUDGE0_PROBE_MIN_MS: '1', JUDGE0_BREAKER_FAILURES: '2' });
  const g = createJudgeGuard(cfg, settings, { log: silentLogger, languageId: 92, deps: { fetchImpl: j.fetchImpl, sleep: async () => {} } });
  assert.ok(await g.runBatch(jobs(1)));
  assert.equal(g.breaker!.snapshot().state, 'closed');

  const full = (await g.budget!.acquire(1))!; // every bit of room is in use...
  g.breaker!.failure('a');
  g.breaker!.failure('b');
  assert.equal(g.breaker!.snapshot().state, 'open');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(g.breaker!.snapshot().state, 'half_open', '...and the probe still got through');
  full.release();
  g.breaker!.stop();
});
