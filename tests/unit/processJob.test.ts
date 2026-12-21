import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getProblem } from '../../src/judge/data/problems.ts';
import type { JudgeProblem, TestCase } from '../../src/judge/types.ts';
import { TestsUnavailableError } from '../../server/hiddenTests.ts';
import { createJudge0Runner, JudgeRejected, type Judge0Runner } from '../../server/judge0Backend.ts';
import { createRunBudget } from '../../server/runBudget.ts';
import { silentLogger } from '../../server/log.ts';
import { processJob, type JobDeps } from '../../server/processJob.ts';
import type { ClaimedJob, Completion, QueueStore } from '../../server/queue.ts';
import { startWorker } from '../../server/worker.ts';

const problem = getProblem('ab-sum') as JudgeProblem;
const hidden: TestCase[] = [{ input: '4 5', output: '9' }, { input: '10 20', output: '30' }];
const answers = new Map([...problem.tests, ...hidden].map((t) => [t.input, t.output]));
const ok = (stdout: string) => ({ status: { id: 3 }, stdout, stderr: '', compile_output: '', time: '0.01', exit_code: 0 });

/** A judge that solves every test correctly, after `ms` milliseconds. */
const correctJudge = (ms = 0): Judge0Runner => async (jobs, hooks) => {
  await hooks?.onAccepted?.();
  if (ms) await new Promise((r) => setTimeout(r, ms));
  return jobs.map((j) => ok(answers.get(j.stdin) ?? ''));
};

const job = (id = 'j1', patch: Partial<ClaimedJob> = {}): ClaimedJob => ({ id, user_id: 'u', problem_id: 'ab-sum', language: 'javascript', code: 'x', created_at: '', ...patch });

function fakeStore(over: Partial<QueueStore> = {}) {
  const calls = { completed: [] as { id: string; r: Completion }[], checking: 0, beats: 0, released: [] as string[], retried: [] as { id: string; message: string; total: number }[] };
  const store: QueueStore = {
    claim: async () => null,
    markChecking: async () => { calls.checking++; return true; },
    heartbeat: async () => { calls.beats++; return true; },
    complete: async (id, _w, r) => { calls.completed.push({ id, r }); return true; },
    release: async (id) => { calls.released.push(id); return true; },
    retry: async (id, _w, info) => { calls.retried.push({ id, ...info }); return 'requeued'; },
    ...over,
  };
  return { store, calls };
}

function deps(store: QueueStore, over: Partial<JobDeps> = {}): JobDeps {
  return {
    store,
    hiddenTests: { forProblem: async () => hidden },
    runBatch: correctJudge(),
    getProblem,
    languageIds: {},
    worker: 'w1',
    heartbeatMs: 5,
    log: silentLogger,
    sleep: async () => {},
    ...over,
  };
}

test('a correct solution is saved as judged, and the job moves to checking', async () => {
  const { store, calls } = fakeStore();
  assert.equal(await processJob(deps(store), job()), 'judged');
  assert.equal(calls.checking, 1);
  assert.equal(calls.completed.length, 1);
  const { r } = calls.completed[0];
  const all = problem.tests.length + hidden.length;
  assert.deepEqual({ status: r.status, verdict: r.verdict, passed: r.passed, total: r.total }, { status: 'judged', verdict: 'accepted', passed: all, total: all });
});

test('judging runs the examples AND the hidden tests', async () => {
  const { store } = fakeStore();
  let count = 0;
  const runBatch: Judge0Runner = async (jobs) => { count = jobs.length; return jobs.map((j) => ok(answers.get(j.stdin) ?? '')); };
  await processJob(deps(store, { runBatch }), job());
  assert.equal(count, problem.tests.length + hidden.length);
});

test('a wrong answer is saved as judged with its verdict', async () => {
  const { store, calls } = fakeStore();
  const runBatch: Judge0Runner = async (jobs) => jobs.map(() => ok('0'));
  assert.equal(await processJob(deps(store, { runBatch }), job()), 'judged');
  assert.equal(calls.completed[0].r.verdict, 'wrong_answer');
});

test('missing hidden tests: nothing is judged and nothing counts', async () => {
  const { store, calls } = fakeStore();
  let ran = false;
  const d = deps(store, {
    hiddenTests: { forProblem: async () => { throw new TestsUnavailableError('ab-sum', 'no row'); } },
    runBatch: async () => { ran = true; return []; },
  });
  assert.equal(await processJob(d, job()), 'failed');
  assert.equal(ran, false, 'the judge must not run on the examples alone');
  assert.deepEqual({ s: calls.completed[0].r.status, v: calls.completed[0].r.verdict }, { s: 'failed', v: 'unavailable' });
});

test('a judge that cannot be reached is handed back for a retry, never saved as a verdict', async () => {
  for (const runBatch of [async () => null, async () => { throw new Error('boom'); }] as Judge0Runner[]) {
    const { store, calls } = fakeStore();
    assert.equal(await processJob(deps(store, { runBatch }), job()), 'retried');
    assert.equal(calls.completed.length, 0, 'nothing is saved as a result');
    assert.equal(calls.retried.length, 1);
    assert.equal(calls.retried[0].id, 'j1');
    assert.equal(calls.retried[0].total, problem.tests.length + hidden.length);
    assert.match(calls.retried[0].message, /could not be reached/);
  }
});

test('an unknown problem or language fails cleanly', async () => {
  const { store, calls } = fakeStore();
  assert.equal(await processJob(deps(store), job('j', { problem_id: 'no-such-problem' })), 'failed');
  assert.equal(calls.completed[0].r.message, 'Unsupported problem or language.');
});

test('a lost lease: the judge is told to stop and no result is saved', async () => {
  const { store, calls } = fakeStore({ heartbeat: async () => false });
  let stopped = false;
  const runBatch: Judge0Runner = async (_jobs, hooks) => {
    for (let i = 0; i < 100 && !hooks?.shouldStop?.(); i++) await new Promise((r) => setTimeout(r, 5));
    stopped = hooks?.shouldStop?.() === true;
    return null;
  };
  assert.equal(await processJob(deps(store, { runBatch }), job()), 'lost');
  assert.equal(stopped, true);
  assert.equal(calls.completed.length, 0);
});

test('a worker whose job was taken over drops its result quietly', async () => {
  const { store } = fakeStore({ complete: async () => false });
  assert.equal(await processJob(deps(store), job()), 'lost');
});

test('a save that fails twice is retried; one that always fails is left for the lease to recover', async () => {
  let n = 0;
  const flaky = fakeStore({ complete: async () => { if (++n < 3) throw new Error('network'); return true; } });
  assert.equal(await processJob(deps(flaky.store), job()), 'judged');
  assert.equal(n, 3);
  const dead = fakeStore({ complete: async () => { throw new Error('down'); } });
  assert.equal(await processJob(deps(dead.store), job()), 'unsaved');
});

test('the lease is extended while a long job runs, and the timer stops afterwards', async () => {
  const { store, calls } = fakeStore();
  await processJob(deps(store, { runBatch: correctJudge(60) }), job());
  assert.ok(calls.beats >= 3, `only ${calls.beats} heartbeats`);
  const after = calls.beats;
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(calls.beats, after, 'the heartbeat timer was not cleared');
});

/* ---------- the worker loop ---------- */

function queueOf(n: number) {
  const waiting = Array.from({ length: n }, (_, i) => job(`q${i}`));
  const done: string[] = [];
  let active = 0;
  let peak = 0;
  const base = fakeStore({
    claim: async () => waiting.shift() ?? null,
    complete: async (id) => { done.push(id); return true; },
  });
  const runBatch: Judge0Runner = async (jobs, hooks) => {
    active++;
    peak = Math.max(peak, active);
    try { return await correctJudge(40)(jobs, hooks); } finally { active--; }
  };
  return { ...base, waiting, done, runBatch, peak: () => peak };
}

const opts = { concurrency: 4, perUser: 2, idleMinMs: 2, idleMaxMs: 10 };
const until = async (cond: () => boolean, ms = 3000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); } };

test('the worker judges jobs in parallel, up to its concurrency, and every job exactly once', async () => {
  const q = queueOf(12);
  const w = startWorker(deps(q.store, { runBatch: q.runBatch }), opts);
  await until(() => q.done.length === 12);
  await w.stop(1000);
  assert.equal(new Set(q.done).size, 12);
  assert.ok(q.peak() > 1, 'jobs ran one at a time');
  assert.ok(q.peak() <= 4, `concurrency limit exceeded: ${q.peak()}`);
  assert.equal(w.counts().judged, 12);
});

test('a claim error does not kill a slot', async () => {
  let fail = 3;
  const q = queueOf(2);
  const claim = q.store.claim;
  q.store.claim = async (w, p) => { if (fail-- > 0) throw new Error('db down'); return claim(w, p); };
  const w = startWorker(deps(q.store, { runBatch: q.runBatch }), { ...opts, concurrency: 1 });
  await until(() => q.done.length === 2);
  await w.stop(1000);
});

test('on shutdown, running jobs are handed back to the queue instead of being lost', async () => {
  const q = queueOf(2);
  const stuck: Judge0Runner = () => new Promise(() => {}); // never returns
  const w = startWorker(deps(q.store, { runBatch: stuck, heartbeatMs: 1000 }), { ...opts, concurrency: 2 });
  await until(() => w.inFlight() === 2);
  const { released } = await w.stop(30);
  assert.equal(released, 2);
  assert.deepEqual(q.calls.released.sort(), ['q0', 'q1']);
  assert.equal(q.done.length, 0);
});

test('an idle worker stops promptly', async () => {
  const q = queueOf(0);
  const w = startWorker(deps(q.store), { ...opts, idleMaxMs: 60_000, idleMinMs: 60_000 });
  const t = Date.now();
  await w.stop(5000);
  assert.ok(Date.now() - t < 1000, 'stop waited out the idle sleep');
});

test('a job claimed just as the worker is told to stop goes back untouched', async () => {
  const q = queueOf(1);
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const claim = q.store.claim;
  q.store.claim = async (w, p) => { await gate; return claim(w, p); }; // the claim is "in flight"
  const w = startWorker(deps(q.store, { runBatch: q.runBatch }), { ...opts, concurrency: 1 });
  const stopped = w.stop(1000);
  release();
  await stopped;
  assert.deepEqual(q.calls.released, ['q0'], 'handed back');
  assert.equal(q.done.length, 0, 'never judged');
});


/* ---------- busy or failing judge: handed back, counted, bounded ---------- */

test('a judge that fails inside (every run ends in Internal Error) is retried too', async () => {
  const { store, calls } = fakeStore();
  const runBatch: Judge0Runner = async (jobs) => jobs.map(() => ({ status: { id: 13 }, stdout: '', stderr: '', compile_output: '', time: '0', exit_code: null }));
  assert.equal(await processJob(deps(store, { runBatch }), job()), 'retried');
  assert.equal(calls.completed.length, 0);
  assert.equal(calls.retried.length, 1);
});

test('what the store says decides the outcome: requeued, out of retries, or no longer ours', async () => {
  const runBatch: Judge0Runner = async () => null;
  for (const [answer, outcome] of [['requeued', 'retried'], ['failed', 'failed'], ['lost', 'lost']] as const) {
    const { store, calls } = fakeStore({ retry: async () => answer });
    assert.equal(await processJob(deps(store, { runBatch }), job()), outcome, answer);
    assert.equal(calls.completed.length, 0, 'a retry never saves a result itself');
  }
});

test('a retry that cannot be saved is tried three times, then left to the lease; a blip on the way is survived', async () => {
  let tries = 0;
  const { store } = fakeStore({ retry: async () => { tries++; throw new Error('network'); } });
  assert.equal(await processJob(deps(store, { runBatch: async () => null }), job()), 'unsaved');
  assert.equal(tries, 3);

  let n = 0;
  const flaky = fakeStore({ retry: async () => { if (++n < 2) throw new Error('blip'); return 'requeued'; } });
  assert.equal(await processJob(deps(flaky.store, { runBatch: async () => null }), job()), 'retried');
  assert.equal(n, 2);
});

test('a request the judge refuses for good is failed at once, not retried', async () => {
  const { store, calls } = fakeStore();
  const runBatch: Judge0Runner = async () => { throw new JudgeRejected(422, 'language_id does not exist'); };
  assert.equal(await processJob(deps(store, { runBatch }), job()), 'failed');
  assert.equal(calls.retried.length, 0);
  assert.match(calls.completed[0].r.message, /refused/);
  assert.equal(calls.completed[0].r.verdict, 'unavailable');
  assert.equal(calls.completed[0].r.total, problem.tests.length + hidden.length);
});

test('a problem that can never be judged (too many tests) is failed at once, not retried', async () => {
  const many: TestCase[] = Array.from({ length: 25 }, (_, i) => ({ input: `${i} 1`, output: String(i + 1) }));
  const { store, calls } = fakeStore();
  assert.equal(await processJob(deps(store, { hiddenTests: { forProblem: async () => many } }), job()), 'failed');
  assert.equal(calls.retried.length, 0);
  assert.equal(calls.completed.length, 1);
});

test('a job taken away while it waits for room is dropped: nothing sent, nothing saved, nothing handed back', async () => {
  let creates = 0;
  const fetchImpl = (async () => { creates++; return new Response('[]', { status: 201 }); }) as typeof fetch;
  const budget = createRunBudget(1);
  const held = (await budget.acquire(1))!; // the judge is full
  const runBatch = createJudge0Runner({ kind: 'self-hosted', baseUrl: 'http://j', headers: {}, pollIntervalMs: 1, deadlineMs: 50 }, { fetchImpl, budget });
  const { store, calls } = fakeStore({ heartbeat: async () => false }); // the lease is gone at the first heartbeat
  const keepAlive = setTimeout(() => {}, 5000); // the heartbeat timer is unref'd on purpose; this keeps the test process alive
  const outcome = await processJob(deps(store, { runBatch, budget }), job());
  clearTimeout(keepAlive);
  assert.equal(outcome, 'lost');
  assert.equal(creates, 0);
  assert.deepEqual({ completed: calls.completed.length, retried: calls.retried.length }, { completed: 0, retried: 0 });
  assert.equal(budget.stats().waiting, 0, 'it left the line');
  held.release();
});

/* ---------- problems from the catalog ---------- */

test('the version of the problem a verdict was judged against is saved with it; the built-in fallback saves none', async () => {
  const outputs = new Map([...problem.tests, ...hidden].map((t) => [t.input, t.output]));
  const runBatch: Judge0Runner = async (jobs) => jobs.map((j) => ({ status: { id: 3 }, stdout: outputs.get(j.stdin) ?? '', stderr: '', compile_output: '', time: '0.01', exit_code: 0 }));

  const fromCatalog = fakeStore();
  assert.equal(await processJob(deps(fromCatalog.store, { runBatch, getProblem: async () => ({ ...problem, version: 4 }) }), job()), 'judged');
  assert.equal(fromCatalog.calls.completed[0].r.judgeInfo?.problemVersion, 4);

  const builtIn = fakeStore();
  assert.equal(await processJob(deps(builtIn.store, { runBatch, getProblem: () => problem }), job()), 'judged');
  assert.equal(builtIn.calls.completed[0].r.judgeInfo?.problemVersion, null);
});

test('an asynchronous lookup that finds nothing fails the job at once: it can never be judged', async () => {
  const { store, calls } = fakeStore();
  assert.equal(await processJob(deps(store, { getProblem: async () => undefined }), job()), 'failed');
  assert.equal(calls.retried.length, 0);
  assert.match(calls.completed[0].r.message, /Unsupported problem/);
});

test('a lookup that throws is not the person\'s fault: the job is handed back for a retry', async () => {
  const { store, calls } = fakeStore();
  assert.equal(await processJob(deps(store, { getProblem: async () => { throw new Error('boom'); } }), job()), 'retried');
  assert.equal(calls.completed.length, 0);
  assert.equal(calls.retried.length, 1);
  assert.match(calls.retried[0].message, /could not be loaded/);
});
