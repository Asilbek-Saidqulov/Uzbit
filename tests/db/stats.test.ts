import { test, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool, PoolClient } from 'pg';
import { parseQueueStats } from '../../server/queueStats.ts';
import { SKIP_DB, addUser, claim, enqueue, freshPool } from './db.ts';
import { pgQueueStore } from './pgStore.ts';

/* Phase 1.6 (migration 0016): the numbers the health endpoint reports. */

let pool: Pool;
before(async () => { if (!SKIP_DB) pool = await freshPool(); });
after(async () => { await pool?.end(); });
beforeEach(async () => { if (!SKIP_DB) await pool.query('truncate public.attempts cascade'); });

const stats = async () => (await pool.query('select public.queue_stats() as s')).rows[0].s as Record<string, number | null>;

/** Judges one attempt for real, then sets how long it waited and how long judging took (seconds ago / durations). */
async function judgedWith(userId: string, opts: { waitS: number; judgeS: number; agoS?: number; status?: 'judged' | 'failed'; rejudge?: boolean }): Promise<string> {
  const id = await enqueue(pool, userId);
  await claim(pool, 'w');
  const done = opts.status === 'failed'
    ? { status: 'failed' as const, verdict: 'unavailable' as const, passed: 0, total: 0, maxTimeMs: 0, message: 'down' }
    : { status: 'judged' as const, verdict: 'accepted' as const, passed: 3, total: 3, maxTimeMs: 5, message: 'ok' };
  await pgQueueStore(pool).complete(id, 'w', done);
  const ago = opts.agoS ?? 10;
  // created -> claimed takes waitS, claimed -> judged takes judgeS, and it all ended `ago` seconds ago
  await pool.query(`update public.attempts set created_at = now() - make_interval(secs => $2::int + $3::int + $4::int), claimed_at = now() - make_interval(secs => $3::int + $4::int) where id = $1`, [id, opts.waitS, opts.judgeS, ago]);
  await pool.query(`update public.attempt_judgements set created_at = now() - make_interval(secs => $2::int), reason = $3 where attempt_id = $1`, [id, ago, opts.rejudge ? 'rejudge' : 'initial']);
  return id;
}

test('an empty system reports zeros and no percentiles', { skip: SKIP_DB }, async () => {
  assert.deepEqual(await stats(), { queued: 0, running: 0, rejudgeBacklog: 0, oldestQueuedAgeS: 0, judged15m: 0, failed15m: 0, waitP50S: null, waitP95S: null, judgeP50S: null, judgeP95S: null });
});

test('waiting and running submissions are counted, and the oldest wait is measured', { skip: SKIP_DB }, async () => {
  const [a, b, c] = [await addUser(pool), await addUser(pool), await addUser(pool)];
  const old = await enqueue(pool, a);
  await enqueue(pool, b);
  await enqueue(pool, c);
  await pool.query(`update public.attempts set created_at = now() - interval '300 seconds' where id = $1`, [old]);
  await claim(pool, 'w'); // takes the oldest
  let s = await stats();
  assert.deepEqual([s.queued, s.running], [2, 1]);
  assert.ok((s.oldestQueuedAgeS as number) < 5, 'the 300 s old one is running now, so the oldest waiting is new');
  await pool.query(`update public.attempts set created_at = now() - interval '240 seconds' where status = 'queued' and created_at = (select min(created_at) from public.attempts where status = 'queued')`);
  s = await stats();
  assert.ok(Math.abs((s.oldestQueuedAgeS as number) - 240) <= 2, `oldest age ${s.oldestQueuedAgeS}`);
});

test('rejudges are counted apart and never make the queue look old', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await judgedWith(u, { waitS: 1, judgeS: 1 });
  await pool.query(`update public.attempts set created_at = now() - interval '2 hours' where id = $1`, [id]);
  await pool.query('select public.rejudge_attempt($1)', [id]);
  const s = await stats();
  assert.deepEqual([s.queued, s.rejudgeBacklog, s.oldestQueuedAgeS], [0, 1, 0], 'a 2-hour-old rejudge is not a waiting submission');
});

test('recent judgings give wait and judge-time percentiles', { skip: SKIP_DB }, async () => {
  const users = await Promise.all([1, 2, 3].map(() => addUser(pool)));
  await judgedWith(users[0], { waitS: 2, judgeS: 1 });
  await judgedWith(users[1], { waitS: 4, judgeS: 3 });
  await judgedWith(users[2], { waitS: 6, judgeS: 5 });
  const s = await stats();
  assert.equal(s.judged15m, 3);
  assert.equal(s.waitP50S, 4);
  assert.equal(s.judgeP50S, 3);
  assert.ok(Math.abs((s.waitP95S as number) - 5.8) < 0.15, `wait p95 ${s.waitP95S}`);
  assert.ok(Math.abs((s.judgeP95S as number) - 4.8) < 0.15, `judge p95 ${s.judgeP95S}`);
});

test('failed judgings are counted, and only the last 15 minutes and first-time judgings count', { skip: SKIP_DB }, async () => {
  const users = await Promise.all([1, 2, 3, 4].map(() => addUser(pool)));
  await judgedWith(users[0], { waitS: 1, judgeS: 1 });
  await judgedWith(users[1], { waitS: 1, judgeS: 1, status: 'failed' });
  await judgedWith(users[2], { waitS: 1, judgeS: 1, agoS: 20 * 60 }); // 20 minutes ago: outside the window
  await judgedWith(users[3], { waitS: 500, judgeS: 500, rejudge: true }); // a rejudge: its wait would be meaningless
  const s = await stats();
  assert.deepEqual([s.judged15m, s.failed15m], [2, 1]);
  assert.equal(s.waitP95S, 1, 'the rejudge and the old one are not in the percentiles');
});

test('the output is exactly what the server-side parser accepts', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  await judgedWith(u, { waitS: 2, judgeS: 1 });
  await enqueue(pool, await addUser(pool));
  const parsed = parseQueueStats(await stats());
  assert.notEqual(parsed, null);
  assert.equal(parsed!.queued, 1);
  assert.equal(parsed!.judged15m, 1);
  assert.ok(parseQueueStats(await (async () => { await pool.query('truncate public.attempts cascade'); return stats(); })()), 'also when empty');
});

test('the queue numbers are not readable from a browser', { skip: SKIP_DB }, async () => {
  for (const role of ['authenticated', 'anon'] as const) {
    const c: PoolClient = await pool.connect();
    try {
      await c.query('begin');
      await c.query(`set local role ${role}`);
      const refused = await c.query('select public.queue_stats()').then(() => false, (e) => /permission denied/i.test(String(e)));
      assert.ok(refused, `${role} could read queue_stats`);
    } finally {
      await c.query('rollback').catch(() => {});
      c.release();
    }
  }
});
