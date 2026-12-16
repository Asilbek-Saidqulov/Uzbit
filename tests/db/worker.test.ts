import { test, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { getProblem } from '../../src/judge/data/problems.ts';
import type { JudgeProblem } from '../../src/judge/types.ts';
import { TestsUnavailableError } from '../../server/hiddenTests.ts';
import type { Judge0Runner } from '../../server/judge0Backend.ts';
import { silentLogger } from '../../server/log.ts';
import type { JobDeps } from '../../server/processJob.ts';
import type { QueueStore } from '../../server/queue.ts';
import { startWorker } from '../../server/worker.ts';
import { SKIP_DB, addUser, attempt, claim, enqueue, expireLease, freshPool, stats } from './db.ts';
import { pgQueueStore } from './pgStore.ts';

/* Phase 1.2: the real worker against the real database (migrations 0010 to 0012). */

let pool: Pool;
before(async () => { if (!SKIP_DB) pool = await freshPool(); });
after(async () => { await pool?.end(); });
beforeEach(async () => { if (!SKIP_DB) await pool.query('truncate public.attempts cascade'); });

const problem = getProblem('ab-sum') as JudgeProblem;
const hidden = [{ input: '4 5', output: '9' }, { input: '10 20', output: '30' }];
const answers = new Map([...problem.tests, ...hidden].map((t) => [t.input, t.output]));
const ok = (stdout: string) => ({ status: { id: 3 }, stdout, stderr: '', compile_output: '', time: '0.01', exit_code: 0 });

function judgeWith(ms: number, stats = { active: 0, peak: 0 }): Judge0Runner {
  return async (jobs, hooks) => {
    stats.active++;
    stats.peak = Math.max(stats.peak, stats.active);
    try {
      await hooks?.onAccepted?.();
      await new Promise((r) => setTimeout(r, ms));
      return jobs.map((j) => ok(answers.get(j.stdin) ?? ''));
    } finally {
      stats.active--;
    }
  };
}

const deps = (store: QueueStore, worker: string, over: Partial<JobDeps> = {}): JobDeps => ({
  store, worker, getProblem, languageIds: {}, heartbeatMs: 50, log: silentLogger, sleep: async () => {},
  hiddenTests: { forProblem: async () => hidden },
  runBatch: judgeWith(0),
  ...over,
});

const opts = { concurrency: 4, perUser: 2, idleMinMs: 5, idleMaxMs: 20 };
const until = async (cond: () => Promise<boolean> | boolean, ms = 8000) => {
  const t = Date.now();
  while (!(await cond())) { if (Date.now() - t > ms) throw new Error('timed out waiting'); await new Promise((r) => setTimeout(r, 10)); }
};
const unfinished = async () => (await pool.query(`select count(*)::int as n from public.attempts where status in ('queued','sending','checking')`)).rows[0].n as number;

/* ---------- fenced writes ---------- */

test('only the worker that holds a job can finish it', { skip: SKIP_DB }, async () => {
  const store = pgQueueStore(pool);
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'A');
  const verdict = { status: 'judged' as const, verdict: 'accepted' as const, passed: 3, total: 3, maxTimeMs: 12, message: 'All tests passed.' };

  assert.equal(await store.complete(id, 'B', verdict), false, 'a stranger cannot finish it');
  assert.equal((await attempt(pool, id)).status, 'sending');
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 });

  assert.equal(await store.complete(id, 'A', verdict), true);
  const row = await attempt(pool, id);
  assert.deepEqual({ s: row.status, v: row.verdict, ver: row.verified, ms: row.max_time_ms, lease: row.lease_until }, { s: 'judged', v: 'accepted', ver: true, ms: 12, lease: null });
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 }, 'the solve reached the rating');

  assert.equal(await store.complete(id, 'A', { ...verdict, verdict: 'wrong_answer' }), false, 'a finished job cannot be rewritten');
  assert.equal((await attempt(pool, id)).verdict, 'accepted');
});

test('a worker that lost its lease cannot overwrite the new owner', { skip: SKIP_DB }, async () => {
  const store = pgQueueStore(pool);
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'slow');
  await expireLease(pool, id);
  assert.equal((await claim(pool, 'fast'))?.id, id, 'the job moved on to another worker');

  const mk = (verdict: 'accepted' | 'wrong_answer') => ({ status: 'judged' as const, verdict, passed: 1, total: 3, maxTimeMs: 1, message: '' });
  assert.equal(await store.heartbeat(id, 'slow'), false);
  assert.equal(await store.markChecking(id, 'slow'), false);
  assert.equal(await store.complete(id, 'slow', mk('wrong_answer')), false, 'the zombie is turned away');
  assert.equal(await store.complete(id, 'fast', mk('accepted')), true);
  assert.equal((await attempt(pool, id)).verdict, 'accepted');
});

test('complete_attempt will not save "unavailable" as a judged result, and failed never counts', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'A');
  await assert.rejects(pool.query(`select public.complete_attempt($1, 'A', 'judged', 'unavailable', 0, 0, 0, '')`, [id]), /not a verdict/);
  await assert.rejects(pool.query(`select public.complete_attempt($1, 'A', 'judged', 'bogus', 0, 0, 0, '')`, [id]), /not a verdict/);
  await assert.rejects(pool.query(`select public.complete_attempt($1, 'A', 'nonsense', 'accepted', 0, 0, 0, '')`, [id]), /status must be/);
  // Even if a buggy worker claims "accepted", a failed run is stored as unavailable and unverified.
  await pool.query(`select public.complete_attempt($1, 'A', 'failed', 'accepted', 3, 3, 5, 'x')`, [id]);
  const row = await attempt(pool, id);
  assert.deepEqual({ s: row.status, v: row.verdict, ver: row.verified }, { s: 'failed', v: 'unavailable', ver: false });
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 });
});

test('release gives a job back with its place and without counting a retry', { skip: SKIP_DB }, async () => {
  const store = pgQueueStore(pool);
  const [a, b] = [await addUser(pool), await addUser(pool)];
  const first = await enqueue(pool, a);
  const second = await enqueue(pool, b);
  const before = await attempt(pool, first);
  await claim(pool, 'A');
  assert.equal(await store.release(first, 'B'), false, 'only the holder can release');
  assert.equal(await store.release(first, 'A'), true);
  const after = await attempt(pool, first);
  assert.deepEqual({ s: after.status, w: after.claimed_by, r: after.retry_count, q: after.queue_seq }, { s: 'queued', w: null, r: 0, q: before.queue_seq });
  assert.equal((await claim(pool, 'C'))?.id, first, 'it is still first in line');
  assert.ok(second);
});

/* ---------- the worker, end to end ---------- */

test('a worker judges many submissions in parallel and ratings follow', { skip: SKIP_DB }, async () => {
  const users = await Promise.all(Array.from({ length: 12 }, () => addUser(pool)));
  for (const u of users) await enqueue(pool, u);
  const st = { active: 0, peak: 0 };
  const t0 = Date.now();
  const w = startWorker(deps(pgQueueStore(pool), 'w1', { runBatch: judgeWith(100, st) }), { ...opts, concurrency: 6 });
  await until(async () => (await unfinished()) === 0);
  const elapsed = Date.now() - t0;
  await w.stop(1000);

  const { rows } = await pool.query(`select status, verdict, verified, total from public.attempts`);
  assert.equal(rows.length, 12);
  assert.ok(rows.every((r) => r.status === 'judged' && r.verdict === 'accepted' && r.verified === true && r.total === 3));
  assert.ok(st.peak >= 4 && st.peak <= 6, `peak concurrency ${st.peak}`);
  assert.ok(elapsed < 12 * 100 * 0.7, `${elapsed} ms is not faster than judging one at a time (1200 ms)`);
  for (const u of users) assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 });
});

test('two workers share one queue and never judge the same submission twice', { skip: SKIP_DB }, async () => {
  const users = await Promise.all(Array.from({ length: 30 }, () => addUser(pool)));
  const ids = new Set<string>();
  for (const u of users) ids.add(await enqueue(pool, u));

  const saved = new Map<string, string[]>(); // attempt id -> workers whose save was accepted
  const counting = (worker: string): QueueStore => {
    const inner = pgQueueStore(pool);
    return { ...inner, complete: async (id, w, r) => { const ok = await inner.complete(id, w, r); if (ok) saved.set(id, [...(saved.get(id) ?? []), worker]); return ok; } };
  };
  const a = startWorker(deps(counting('A'), 'A', { runBatch: judgeWith(15) }), { ...opts, concurrency: 4 });
  const b = startWorker(deps(counting('B'), 'B', { runBatch: judgeWith(15) }), { ...opts, concurrency: 4 });
  await until(async () => (await unfinished()) === 0);
  await Promise.all([a.stop(1000), b.stop(1000)]);

  assert.deepEqual([...saved.keys()].sort(), [...ids].sort(), 'every submission was saved');
  for (const [id, who] of saved) assert.equal(who.length, 1, `${id} was saved by ${who.join(',')}`);
  const byWorker = [...saved.values()].flat();
  assert.ok(byWorker.includes('A') && byWorker.includes('B'), 'both workers did work');
});

test('a submission whose worker died is picked up and judged by another', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'crashed-worker'); // claimed, then the process vanished
  const w = startWorker(deps(pgQueueStore(pool), 'rescuer'), opts);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await attempt(pool, id)).status, 'sending', 'still within its lease');
  await expireLease(pool, id);
  await until(async () => (await attempt(pool, id)).status === 'judged');
  await w.stop(1000);
  const row = await attempt(pool, id);
  assert.deepEqual({ v: row.verdict, by: row.claimed_by, retry: row.retry_count }, { v: 'accepted', by: 'rescuer', retry: 1 });
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 });
});

test('a problem without hidden tests is never judged and never counts', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  let ran = false;
  const w = startWorker(deps(pgQueueStore(pool), 'w1', {
    hiddenTests: { forProblem: async () => { throw new TestsUnavailableError('ab-sum', 'no row'); } },
    runBatch: async () => { ran = true; return []; },
  }), opts);
  await until(async () => (await attempt(pool, id)).status === 'failed');
  await w.stop(1000);
  const row = await attempt(pool, id);
  assert.deepEqual({ ran, v: row.verdict, ver: row.verified }, { ran: false, v: 'unavailable', ver: false });
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 });
});

test('on shutdown a running submission goes back to the queue and another worker finishes it', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  const stuck: Judge0Runner = () => new Promise(() => {});
  const w1 = startWorker(deps(pgQueueStore(pool), 'old', { runBatch: stuck, heartbeatMs: 1000 }), opts);
  await until(async () => (await attempt(pool, id)).status === 'sending');
  assert.deepEqual(await w1.stop(20), { released: 1 });
  const row = await attempt(pool, id);
  assert.deepEqual({ s: row.status, r: row.retry_count }, { s: 'queued', r: 0 });
  const w2 = startWorker(deps(pgQueueStore(pool), 'new'), opts);
  await until(async () => (await attempt(pool, id)).status === 'judged');
  await w2.stop(1000);
  assert.equal((await attempt(pool, id)).claimed_by, 'new');
});
