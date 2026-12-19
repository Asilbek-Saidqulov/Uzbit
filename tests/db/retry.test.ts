import { test, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { getProblem } from '../../src/judge/data/problems.ts';
import { fromBase64, toBase64 } from '../../src/judge/engine/proxyRules.ts';
import type { JudgeProblem } from '../../src/judge/types.ts';
import type { Judge0Config } from '../../server/config.ts';
import { createJudgeGuard, guardSettingsFromEnv } from '../../server/judgeGuard.ts';
import type { Judge0Runner } from '../../server/judge0Backend.ts';
import { silentLogger } from '../../server/log.ts';
import { startWorker, type WorkerHandle } from '../../server/worker.ts';
import { SKIP_DB, addUser, attempt, claim, enqueue, expireLease, freshPool, stats } from './db.ts';
import { pgQueueStore } from './pgStore.ts';

/* Phase 1 finish (migration 0018): a submission the judge could not run is retried, bounded, and never lost. */

let pool: Pool;
before(async () => { if (!SKIP_DB) pool = await freshPool(); });
after(async () => { await pool?.end(); });
beforeEach(async () => { if (!SKIP_DB) await pool.query('truncate public.attempts cascade'); });

const store = () => pgQueueStore(pool);
const retry = async (id: string, worker = 'w', message = 'judge down') => (await pool.query('select public.retry_attempt($1, $2, $3) as r', [id, worker, message])).rows[0].r as string;
const accepted = { status: 'judged' as const, verdict: 'accepted' as const, passed: 3, total: 3, maxTimeMs: 7, message: 'All tests passed.' };

/* ---------- the SQL function ---------- */

test('a retried job goes back in the queue with its place, counted once, and is not a verdict', { skip: SKIP_DB }, async () => {
  const [a, b] = [await addUser(pool), await addUser(pool)];
  const first = await enqueue(pool, a);
  const second = await enqueue(pool, b);
  const before = await attempt(pool, first);
  assert.equal((await claim(pool, 'w'))?.id, first);

  assert.equal(await retry(first), 'requeued');
  const row = await attempt(pool, first);
  assert.deepEqual(
    { s: row.status, who: row.claimed_by, lease: row.lease_until, n: row.retry_count, q: row.queue_seq, ver: row.verified, v: row.verdict },
    { s: 'queued', who: null, lease: null, n: 1, q: before.queue_seq, ver: false, v: 'unavailable' }
  );
  assert.match(row.message, /Trying again/);
  assert.equal((await claim(pool, 'w2'))?.id, first, 'still first in line, ahead of the person behind');
  assert.ok(second);
  assert.deepEqual(await stats(pool, a), { rating: 0, solved: 0 });
});

test('only the worker that holds the job can retry it', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  assert.equal(await retry(id), 'lost', 'not claimed yet');
  await claim(pool, 'A');
  assert.equal(await retry(id, 'B'), 'lost', 'someone else\'s job');
  assert.deepEqual({ s: (await attempt(pool, id)).status, n: (await attempt(pool, id)).retry_count }, { s: 'sending', n: 0 });
  assert.equal(await store().complete(id, 'A', accepted), true);
  assert.equal(await retry(id, 'A'), 'lost', 'already finished');
  assert.equal((await attempt(pool, id)).verdict, 'accepted', 'the verdict is untouched');
  assert.equal(await retry('00000000-0000-0000-0000-000000000000', 'A'), 'lost', 'no such job');
});

test('a worker whose lease expired cannot retry a job that has moved on', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'slow');
  await expireLease(pool, id);
  assert.equal((await claim(pool, 'fast'))?.id, id);
  assert.equal(await retry(id, 'slow'), 'lost');
  assert.equal((await attempt(pool, id)).claimed_by, 'fast', 'the new owner keeps it');
  assert.equal(await retry(id, 'fast'), 'requeued');
});

test('retries are bounded: three go back in the queue, the fourth fails it as unavailable, and it never costs a rating point', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  for (let i = 1; i <= 3; i++) {
    assert.equal((await claim(pool, 'w'))?.id, id);
    assert.equal(await retry(id), 'requeued', `retry ${i}`);
    assert.equal((await attempt(pool, id)).retry_count, i);
  }
  assert.equal((await claim(pool, 'w'))?.id, id);
  assert.equal(await retry(id, 'w', 'The judge service could not be reached. Try again in a moment.'), 'failed');
  const row = await attempt(pool, id);
  assert.deepEqual({ s: row.status, v: row.verdict, ver: row.verified, who: row.claimed_by, n: row.retry_count }, { s: 'failed', v: 'unavailable', ver: false, who: null, n: 4 });
  assert.equal(row.message, 'The judge service could not be reached. Try again in a moment.');
  assert.equal(await claim(pool, 'w'), null, 'it is out of the queue');
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 });
});

test('the retry limit is shared with the lease reaper, so a job cannot get more tries by dying differently', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'w');
  await expireLease(pool, id);
  await claim(pool, 'x'); // the reaper requeues it (retry 1) and x takes it
  assert.equal((await attempt(pool, id)).retry_count, 1);
  assert.equal(await retry(id, 'x'), 'requeued');
  assert.equal((await attempt(pool, id)).retry_count, 2);
});

test('the message is optional, and kept short', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  for (let i = 0; i < 3; i++) { await claim(pool, 'w'); await retry(id); }
  await claim(pool, 'w');
  assert.equal(await retry(id, 'w', 'x'.repeat(2000)), 'failed');
  assert.equal((await attempt(pool, id)).message.length, 500);

  const id2 = await enqueue(pool, await addUser(pool));
  await pool.query(`update public.attempts set status = 'checking', claimed_by = 'w', retry_count = 3, lease_until = now() + interval '1 minute' where id = $1`, [id2]);
  assert.equal((await pool.query('select public.retry_attempt($1, $2) as r', [id2, 'w'])).rows[0].r, 'failed');
  assert.match((await attempt(pool, id2)).message, /could not be reached/);
});

test('a retried job frees its owner\'s running slot at once, and goes straight back to the front', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const a = await enqueue(pool, u);
  const b = await enqueue(pool, u);
  assert.equal((await claim(pool, 'w', 1))?.id, a);
  assert.equal(await claim(pool, 'w2', 1), null, 'one running job is this person\'s limit');
  assert.equal(await retry(a), 'requeued');
  assert.equal((await claim(pool, 'w2', 1))?.id, a, 'a, not b: its place was kept');
  assert.ok(b);
});

test('a rejudge that cannot run keeps its low priority, and when retries run out the old result comes back untouched', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  await claim(pool, 'w');
  assert.equal(await store().complete(id, 'w', accepted), true);
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 });
  assert.equal((await pool.query('select public.rejudge_attempt($1) as ok', [id])).rows[0].ok, true);

  for (let i = 0; i < 3; i++) {
    assert.equal((await claim(pool, 'w'))?.id, id);
    assert.equal(await retry(id), 'requeued');
    const row = await attempt(pool, id);
    assert.deepEqual({ s: row.status, v: row.verdict, ver: row.verified, p: row.priority, r: row.rejudging }, { s: 'queued', v: 'accepted', ver: true, p: -1, r: true }, `after retry ${i + 1}`);
    assert.equal(row.message, 'All tests passed.', 'the person still sees their old result');
    assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 }, 'the rating does not move');
  }
  await claim(pool, 'w');
  assert.equal(await retry(id), 'failed');
  const row = await attempt(pool, id);
  assert.deepEqual({ s: row.status, v: row.verdict, ver: row.verified, p: row.priority, r: row.rejudging, before: row.status_before_rejudge, msg: row.message }, { s: 'judged', v: 'accepted', ver: true, p: 0, r: false, before: null, msg: 'All tests passed.' });
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 }, 'an outage never takes away a solve');
});

/* ---------- the whole thing: real worker, real queue, a judge that goes down ---------- */

const problem = getProblem('ab-sum') as JudgeProblem;
const hidden = [{ input: '4 5', output: '9' }, { input: '10 20', output: '30' }];
const answers = new Map([...problem.tests, ...hidden].map((t) => [t.input, t.output]));
const ok = (stdout: string) => ({ status: { id: 3 }, stdout, stderr: '', compile_output: '', time: '0.01', exit_code: 0 });
const start = (runBatch: Judge0Runner, extra: Partial<Parameters<typeof startWorker>[0]> = {}, concurrency = 2): WorkerHandle =>
  startWorker(
    { store: store(), hiddenTests: { forProblem: async () => hidden }, runBatch, getProblem, languageIds: {}, worker: 'w', heartbeatMs: 1000, log: silentLogger, sleep: async () => {}, ...extra },
    { concurrency, perUser: 2, idleMinMs: 5, idleMaxMs: 20 }
  );
async function until(cond: () => Promise<boolean> | boolean, ms = 8000) { const end = Date.now() + ms; while (!(await cond())) { if (Date.now() > end) throw new Error('timed out waiting'); await new Promise((r) => setTimeout(r, 10)); } }
const statuses = async () => Object.fromEntries((await pool.query('select status, count(*)::int as n from public.attempts group by status')).rows.map((r) => [r.status, r.n]));

test('a judge that fails twice and then works: the person gets a real verdict and the rating, and never notices', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  let batches = 0;
  const flaky: Judge0Runner = async (jobs) => (++batches <= 2 ? null : jobs.map((j) => ok(answers.get(j.stdin) ?? '')));
  const w = start(flaky);
  await until(async () => (await attempt(pool, id)).status === 'judged');
  await w.stop(1000);
  const row = await attempt(pool, id);
  assert.deepEqual({ v: row.verdict, ver: row.verified, n: row.retry_count }, { v: 'accepted', ver: true, n: 2 });
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 });
  assert.deepEqual(w.counts(), { claimed: 3, judged: 1, retried: 2, failed: 0, lost: 0, unsaved: 0 });
});

test('a judge that never works: after its retries the submission fails as unavailable, costs nothing, and the queue moves on', { skip: SKIP_DB }, async () => {
  const [a, b] = [await addUser(pool), await addUser(pool)];
  const id = await enqueue(pool, a);
  const w = start(async () => null, {}, 1);
  await until(async () => (await attempt(pool, id)).status === 'failed');
  const row = await attempt(pool, id);
  assert.deepEqual({ v: row.verdict, ver: row.verified, n: row.retry_count }, { v: 'unavailable', ver: false, n: 4 });
  assert.deepEqual(await stats(pool, a), { rating: 0, solved: 0 });
  assert.deepEqual(w.counts(), { claimed: 4, judged: 0, retried: 3, failed: 1, lost: 0, unsaved: 0 });

  const next = await enqueue(pool, b); // the worker is not wedged
  await until(async () => (await attempt(pool, next)).status === 'failed');
  await w.stop(1000);
});

/** A Judge0 that answers correctly while up and HTTP 503 while down, behind the real runner, budget and breaker. */
function outageRig(downMs: number) {
  const state = { down: true, creates: 0 };
  setTimeout(() => { state.down = false; }, downMs);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  const stdins = new Map<string, string>();
  let n = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (state.down) return json({ error: 'down' }, 503);
    if (init?.method === 'POST') {
      state.creates++;
      const subs = JSON.parse(String(init.body)).submissions as { stdin: string }[];
      return json(subs.map((s) => { const token = `t${++n}`; stdins.set(token, fromBase64(s.stdin) ?? ''); return { token }; }), 201);
    }
    return json({ submissions: (url.searchParams.get('tokens') ?? '').split(',').map((token) => ({ token, status: { id: 3 }, stdout: toBase64(answers.get(stdins.get(token) ?? '') ?? ''), time: '0.01', exit_code: 0 })) });
  }) as typeof fetch;
  return { fetchImpl, state };
}
const cfg: Judge0Config = { kind: 'self-hosted', baseUrl: 'http://judge', headers: {}, pollIntervalMs: 1, deadlineMs: 2000 };

test('during an outage the breaker holds the work back, so nothing fails; when the judge returns everything is judged', { skip: SKIP_DB }, async () => {
  const users = await Promise.all(Array.from({ length: 6 }, () => addUser(pool)));
  const ids = [];
  for (const u of users) ids.push(await enqueue(pool, u));
  const { fetchImpl } = outageRig(400);
  const guard = createJudgeGuard(cfg, guardSettingsFromEnv({ JUDGE0_PROBE_MIN_MS: '30', JUDGE0_PROBE_MAX_MS: '60' }), { log: silentLogger, languageId: 92, deps: { fetchImpl, sleep: async () => {} } });
  const w = start(guard.runBatch, { breaker: guard.breaker, budget: guard.budget });
  await until(async () => (await statuses()).judged === 6, 15000);
  await w.stop(1000);
  guard.breaker!.stop();
  assert.deepEqual(await statuses(), { judged: 6 });
  const rows = await Promise.all(ids.map((id) => attempt(pool, id)));
  assert.ok(rows.every((r) => r.verdict === 'accepted' && r.verified));
  assert.ok(rows.every((r) => r.retry_count <= 2), `retries used: ${rows.map((r) => r.retry_count)}`);
  assert.ok(guard.breaker!.snapshot().opened >= 1, 'the breaker did open');
  for (const u of users) assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 });
});

test('the same outage WITHOUT the breaker burns every submission\'s retries within moments (why the breaker exists)', { skip: SKIP_DB }, async () => {
  const users = await Promise.all(Array.from({ length: 6 }, () => addUser(pool)));
  for (const u of users) await enqueue(pool, u);
  const { fetchImpl } = outageRig(400);
  const guard = createJudgeGuard(cfg, guardSettingsFromEnv({ JUDGE0_BREAKER: 'off' }), { log: silentLogger, languageId: 92, deps: { fetchImpl, sleep: async () => {} } });
  const w = start(guard.runBatch, { budget: guard.budget });
  await until(async () => ((await statuses()).failed ?? 0) + ((await statuses()).judged ?? 0) === 6, 15000);
  await w.stop(1000);
  assert.ok(((await statuses()).failed ?? 0) > 0, 'people were failed by an outage that only lasted a fraction of a second');
});
