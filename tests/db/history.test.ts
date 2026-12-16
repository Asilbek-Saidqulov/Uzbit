import { test, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool, PoolClient } from 'pg';
import { getProblem } from '../../src/judge/data/problems.ts';
import type { JudgeProblem } from '../../src/judge/types.ts';
import type { Judge0Runner } from '../../server/judge0Backend.ts';
import { silentLogger } from '../../server/log.ts';
import type { JobDeps } from '../../server/processJob.ts';
import { startWorker } from '../../server/worker.ts';
import { SKIP_DB, addUser, attempt, claim, enqueue, expireLease, freshPool, judge, stats } from './db.ts';
import { pgQueueStore } from './pgStore.ts';

/* Phase 1.5 (migration 0015): judgement history, rejudge, and what must never be lost. */

let pool: Pool;
before(async () => { if (!SKIP_DB) pool = await freshPool(); });
after(async () => { await pool?.end(); });
beforeEach(async () => { if (!SKIP_DB) await pool.query('truncate public.attempts cascade'); });

const store = () => pgQueueStore(pool);
const done = (verdict: 'accepted' | 'wrong_answer', over: Record<string, unknown> = {}) => ({
  status: 'judged' as const, verdict, passed: verdict === 'accepted' ? 3 : 1, total: 3, maxTimeMs: 7, message: verdict === 'accepted' ? 'All tests passed.' : 'Wrong answer on test 2 of 3.', ...over,
});
const history = async (id: string) => (await pool.query('select * from public.attempt_judgements where attempt_id = $1 order by id', [id])).rows;

/** Enqueues, claims and completes one attempt as worker "w". */
async function judged(userId: string, verdict: 'accepted' | 'wrong_answer', extra: Record<string, unknown> = {}): Promise<string> {
  const id = await enqueue(pool, userId);
  await claim(pool, 'w');
  assert.equal(await store().complete(id, 'w', { ...done(verdict), ...extra }), true);
  return id;
}

/* ---------- history ---------- */

test('every judging adds a history row; the old complete_attempt still works and is logged', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'w');
  assert.equal((await pool.query(`select public.complete_attempt($1, 'w', 'judged', 'accepted', 3, 3, 9, 'ok') as ok`, [id])).rows[0].ok, true);
  const rows = await history(id);
  assert.equal(rows.length, 1);
  assert.deepEqual({ r: rows[0].reason, v: rows[0].verdict, applied: rows[0].applied, results: rows[0].results, hash: rows[0].test_set_hash }, { r: 'initial', v: 'accepted', applied: true, results: null, hash: null });
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 });
});

test('per-test results, the test-set hash and the judge info are kept on the attempt and in the history', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const results = [{ n: 1, hidden: false, verdict: 'accepted', timeMs: 4 }, { n: 2, hidden: true, verdict: 'wrong_answer', timeMs: 6 }];
  const id = await judged(u, 'wrong_answer', { results, testSetHash: 'h1', judgeInfo: { backend: 'rapidapi', judge0: '1.13.1' } });
  const a = await attempt(pool, id);
  assert.deepEqual({ hash: a.test_set_hash, info: a.judge_info, judged: a.judged_at !== null }, { hash: 'h1', info: { backend: 'rapidapi', judge0: '1.13.1' }, judged: true });
  const [h] = await history(id);
  assert.deepEqual(h.results, results);
  assert.equal(h.test_set_hash, 'h1');
  assert.equal(h.worker, 'w');
});

test('a result that is not an array is not stored as per-test results', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'w');
  await pool.query(`select public.complete_attempt_v2($1, 'w', 'judged', 'accepted', 3, 3, 1, '', '{"a":1}'::jsonb, 'h', null)`, [id]);
  assert.equal((await history(id))[0].results, null);
});

test('a result is only logged when the save is accepted (a stranger leaves no trace)', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'owner');
  assert.equal(await store().complete(id, 'stranger', done('accepted')), false);
  assert.equal((await history(id)).length, 0);
});

/* ---------- rejudge ---------- */

test('rejudge keeps the old verdict and rating until the new result arrives, and runs behind live work', { skip: SKIP_DB }, async () => {
  const [a, b] = [await addUser(pool), await addUser(pool)];
  const old = await judged(a, 'accepted');
  assert.deepEqual(await stats(pool, a), { rating: 10, solved: 1 });

  assert.equal((await pool.query('select public.rejudge_attempt($1) as ok', [old])).rows[0].ok, true);
  const q = await attempt(pool, old);
  assert.deepEqual({ s: q.status, v: q.verdict, ver: q.verified, p: q.priority, r: q.rejudging, before: q.status_before_rejudge }, { s: 'queued', v: 'accepted', ver: true, p: -1, r: true, before: 'judged' });
  assert.deepEqual(await stats(pool, a), { rating: 10, solved: 1 }, 'the rating does not flicker while it waits');

  const live = await enqueue(pool, b); // newer, but a real submission
  assert.equal((await claim(pool, 'w'))?.id, live, 'live work goes before a rejudge');
  assert.equal((await claim(pool, 'w2'))?.id, old, 'then the rejudge');
});

test('a rejudge that changes the verdict updates history and rating (Accepted becomes Wrong answer)', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await judged(u, 'accepted', { testSetHash: 'old-tests' });
  await pool.query('select public.rejudge_attempt($1)', [id]);
  await claim(pool, 'w2');
  assert.equal(await store().complete(id, 'w2', { ...done('wrong_answer'), testSetHash: 'fixed-tests' }), true);

  const a = await attempt(pool, id);
  assert.deepEqual({ s: a.status, v: a.verdict, r: a.rejudging, p: a.priority, hash: a.test_set_hash, before: a.status_before_rejudge }, { s: 'judged', v: 'wrong_answer', r: false, p: 0, hash: 'fixed-tests', before: null });
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 }, 'a solve that no longer holds is no longer counted');
  const h = await history(id);
  assert.deepEqual(h.map((r) => [r.reason, r.verdict, r.applied, r.test_set_hash]), [['initial', 'accepted', true, 'old-tests'], ['rejudge', 'wrong_answer', true, 'fixed-tests']]);
});

test('a rejudge that finds the solution correct restores the rating a bad test had denied', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await judged(u, 'wrong_answer');
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 });
  await pool.query('select public.rejudge_attempt($1)', [id]);
  await claim(pool, 'w2');
  await store().complete(id, 'w2', done('accepted'));
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 });
});

test('a rejudge that cannot finish puts the previous result back untouched', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await judged(u, 'accepted', { testSetHash: 'h1' });
  await pool.query('select public.rejudge_attempt($1)', [id]);
  await claim(pool, 'w2');
  const failed = { status: 'failed' as const, verdict: 'unavailable' as const, passed: 0, total: 0, maxTimeMs: 0, message: 'The judge service could not be reached.' };
  assert.equal(await store().complete(id, 'w2', failed), true);

  const a = await attempt(pool, id);
  assert.deepEqual({ s: a.status, v: a.verdict, ver: a.verified, passed: a.passed, hash: a.test_set_hash, r: a.rejudging, p: a.priority }, { s: 'judged', v: 'accepted', ver: true, passed: 3, hash: 'h1', r: false, p: 0 });
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 }, 'an outage cannot erase an earlier solve');
  const h = await history(id);
  assert.deepEqual(h.map((r) => [r.reason, r.verdict, r.applied]), [['initial', 'accepted', true], ['rejudge', 'unavailable', false]]);
});

test('a rejudge whose worker keeps dying also ends with the previous result back', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await judged(u, 'accepted');
  await pool.query('select public.rejudge_attempt($1)', [id]);
  for (let i = 0; i < 4; i++) {
    assert.equal((await claim(pool, `w${i}`))?.id, id, `claim ${i}`);
    await expireLease(pool, id);
  }
  await claim(pool, 'reaper'); // this call's reaper gives up on the exhausted rejudge
  const a = await attempt(pool, id);
  assert.deepEqual({ s: a.status, v: a.verdict, ver: a.verified, r: a.rejudging, p: a.priority }, { s: 'judged', v: 'accepted', ver: true, r: false, p: 0 });
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 });
});

test('a rejudge of a failed (unavailable) submission goes back to failed if it cannot finish', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'w');
  await store().complete(id, 'w', { status: 'failed', verdict: 'unavailable', passed: 0, total: 0, maxTimeMs: 0, message: 'down' });
  await pool.query('select public.rejudge_attempt($1)', [id]);
  await claim(pool, 'w2');
  await store().complete(id, 'w2', { status: 'failed', verdict: 'unavailable', passed: 0, total: 0, maxTimeMs: 0, message: 'still down' });
  const a = await attempt(pool, id);
  assert.deepEqual({ s: a.status, v: a.verdict, ver: a.verified }, { s: 'failed', v: 'unavailable', ver: false });
});

test('only finished submissions that are not already being rejudged can be rejudged', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const rejudge = async (id: string) => (await pool.query('select public.rejudge_attempt($1) as ok', [id])).rows[0].ok as boolean;
  const queued = await enqueue(pool, u);
  assert.equal(await rejudge(queued), false, 'queued');
  await claim(pool, 'w');
  assert.equal(await rejudge(queued), false, 'being judged right now');
  await store().complete(queued, 'w', done('accepted'));
  assert.equal(await rejudge(queued), true);
  assert.equal(await rejudge(queued), false, 'already being rejudged');
  assert.equal(await rejudge('00000000-0000-0000-0000-000000000000'), false, 'no such submission');
});

test('rejudge_problem selects by problem and verdict, and leaves everything else alone', { skip: SKIP_DB }, async () => {
  const [a, b, c] = [await addUser(pool), await addUser(pool), await addUser(pool)];
  const accepted = await judged(a, 'accepted');
  const wrong = await judged(b, 'wrong_answer');
  const otherProblem = await enqueue(pool, c, 'gcd');
  await claim(pool, 'w');
  await store().complete(otherProblem, 'w', done('accepted'));
  const stillQueued = await enqueue(pool, await addUser(pool));

  const n = async (verdicts: string[] | null) => (await pool.query('select public.rejudge_problem($1, $2) as n', ['ab-sum', verdicts])).rows[0].n as number;
  assert.equal(await n(['wrong_answer']), 1);
  assert.equal((await attempt(pool, wrong)).rejudging, true);
  assert.equal((await attempt(pool, accepted)).rejudging, false, 'a different verdict was left alone');
  assert.equal(await n(['wrong_answer']), 0, 'already being rejudged');
  assert.equal(await n(null), 1, 'the accepted one');
  assert.equal((await attempt(pool, otherProblem)).rejudging, false, 'another problem');
  assert.equal((await attempt(pool, stillQueued)).rejudging, false, 'work that was not finished');
});

test('a rejudge backlog does not make a new submission look far back in the line', { skip: SKIP_DB }, async () => {
  const old = [];
  for (let i = 0; i < 5; i++) old.push(await judged(await addUser(pool), 'accepted'));
  await pool.query('select public.rejudge_problem($1)', ['ab-sum']);
  const live = await enqueue(pool, await addUser(pool));
  const { rows } = await pool.query('select queue_position from public.submission_feed where id = $1', [live]);
  assert.equal(rows[0].queue_position, 1, 'five rejudges are behind it, not in front');
});

/* ---------- the whole thing, with a real worker: fix a bad test, rejudge, rating is repaired ---------- */

const problem = getProblem('ab-sum') as JudgeProblem;
const ok = (stdout: string) => ({ status: { id: 3 }, stdout, stderr: '', compile_output: '', time: '0.01', exit_code: 0 });

test('end to end: a wrong hidden test wrongly fails a correct solution; fix it, rejudge, and it is Accepted', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  // The judge solves everything correctly (it adds the two numbers). One hidden test has a typo in its expected answer.
  const hiddenTests = [{ input: '4 5', output: '9' }, { input: '10 20', output: '31' /* should be 30 */ }];
  const sum: Judge0Runner = async (jobs) => jobs.map((j) => ok(String(j.stdin.trim().split(/\s+/).reduce((s, x) => s + Number(x), 0))));
  const deps: JobDeps = {
    store: store(), worker: 'wk', getProblem, languageIds: {}, heartbeatMs: 1000, log: silentLogger, sleep: async () => {},
    hiddenTests: { forProblem: async () => hiddenTests }, runBatch: sum,
    judgeInfo: async () => ({ backend: 'rapidapi', worker: 'wk' }),
  };
  const w = startWorker(deps, { concurrency: 2, perUser: 2, idleMinMs: 5, idleMaxMs: 20 });
  const until = async (cond: () => Promise<boolean>) => { const t = Date.now(); while (!(await cond())) { if (Date.now() - t > 8000) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };

  await until(async () => (await attempt(pool, id)).status === 'judged');
  const first = await attempt(pool, id);
  assert.equal(first.verdict, 'wrong_answer', 'the typo fails a correct solution');
  assert.equal(first.message, `Wrong answer on test ${problem.tests.length + 2} of ${problem.tests.length + 2}.`);
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 });

  hiddenTests[1] = { input: '10 20', output: '30' }; // the setter fixes the test
  await pool.query('select public.rejudge_problem($1)', ['ab-sum']);
  await until(async () => (await attempt(pool, id)).verdict === 'accepted');
  await w.stop(1000);

  const fixed = await attempt(pool, id);
  assert.notEqual(fixed.test_set_hash, first.test_set_hash, 'the test set is recognisably different');
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 }, 'the rating a typo denied is restored');
  const h = await history(id);
  assert.deepEqual(h.map((r) => [r.reason, r.verdict]), [['initial', 'wrong_answer'], ['rejudge', 'accepted']]);
  assert.equal(h[0].results.filter((t: { verdict: string }) => t.verdict === 'wrong_answer').length, 1, 'exactly the typo test failed');
  assert.equal(h[0].results.find((t: { verdict: string }) => t.verdict === 'wrong_answer').hidden, true);
  assert.ok(h[1].results.every((t: { verdict: string }) => t.verdict === 'accepted'));
  assert.equal(h[0].judge_info.backend, 'rapidapi');
  assert.equal(h[0].judge_info.languageId, 92);
});

/* ---------- access ---------- */

async function as<T>(role: 'anon' | 'authenticated', userId: string | null, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? '']);
    return await fn(c);
  } finally {
    await c.query('rollback').catch(() => {});
    c.release();
  }
}

test('the history and the rejudge functions are not reachable from a browser', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await judged(u, 'accepted', { testSetHash: 'secret-hash', results: [{ n: 1, hidden: true, verdict: 'accepted', timeMs: 1 }] });
  for (const role of ['authenticated', 'anon'] as const) {
    const rows = await as(role, u, async (c) => c.query('select * from public.attempt_judgements').then((r) => r.rows.length, () => 0));
    assert.equal(rows, 0, `${role} can read the history`);
    for (const sql of [`select public.rejudge_attempt('${id}')`, `select public.rejudge_problem('ab-sum', null)`, `select public.complete_attempt_v2('${id}', 'x', 'judged', 'accepted', 3, 3, 1, '', null, null, null)`]) {
      const refused = await as(role, u, async (c) => c.query(sql).then(() => false, (e) => /permission denied/i.test(String(e))));
      assert.ok(refused, `${role} could run: ${sql}`);
    }
  }
  assert.equal((await attempt(pool, id)).rejudging, false);
});

test('a browser cannot read the new columns of someone else\'s attempt, and sees only its own', { skip: SKIP_DB }, async () => {
  const [a, b] = [await addUser(pool), await addUser(pool)];
  const mine = await judged(a, 'accepted', { testSetHash: 'mine' });
  await judged(b, 'accepted', { testSetHash: 'theirs' });
  const rows = await as('authenticated', a, async (c) => (await c.query('select id, test_set_hash from public.attempts')).rows);
  assert.deepEqual(rows.map((r) => r.id), [mine]);
});
