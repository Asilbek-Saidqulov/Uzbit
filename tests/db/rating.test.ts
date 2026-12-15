import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { SKIP_DB, freshPool, addUser, enqueue, judge, stats } from './db.ts';

/* Regression for migration 0010: a solve judged through the queue must reach the rating. */

let pool: Pool;
before(async () => { if (!SKIP_DB) pool = await freshPool(); });
after(async () => { await pool?.end(); });

test('a solve judged through the queue updates rating and solved count', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 });
  const id = await enqueue(pool, u, 'ab-sum');
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 }, 'queued work must not count');
  await judge(pool, id, 'accepted');
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 }, 'an easy problem is worth 10');
});

test('earlier verified failures cost a point; the later accepted solve still counts once', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  await judge(pool, await enqueue(pool, u, 'ab-sum'), 'wrong_answer', 2);
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 });
  await judge(pool, await enqueue(pool, u, 'ab-sum'), 'accepted');
  assert.deepEqual(await stats(pool, u), { rating: 9, solved: 1 });
  // Solving the same problem again must not add points a second time.
  await judge(pool, await enqueue(pool, u, 'ab-sum'), 'accepted');
  assert.deepEqual(await stats(pool, u), { rating: 9, solved: 1 });
});

test('an unavailable result never counts, and time and memory limits cost nothing', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  await judge(pool, await enqueue(pool, u, 'ab-sum'), 'unavailable', 0);
  await judge(pool, await enqueue(pool, u, 'ab-sum'), 'time_limit', 3);
  await judge(pool, await enqueue(pool, u, 'ab-sum'), 'memory_limit', 3);
  await judge(pool, await enqueue(pool, u, 'ab-sum'), 'accepted');
  assert.deepEqual(await stats(pool, u), { rating: 10, solved: 1 });
});

test('queue bookkeeping alone does not change the rating', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u, 'ab-sum');
  await pool.query(`update public.attempts set status = 'checking', lease_until = now() + interval '1 minute' where id = $1`, [id]);
  assert.deepEqual(await stats(pool, u), { rating: 0, solved: 0 });
});
