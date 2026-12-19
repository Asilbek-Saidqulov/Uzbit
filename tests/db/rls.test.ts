import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool, PoolClient } from 'pg';
import { SKIP_DB, addUser, enqueue, freshPool, judge } from './db.ts';

/*
 * What a browser can see and do. Realtime (migration 0013) delivers a row to someone only if row level security
 * lets them read it, so these rules are what keeps one person's code and results away from another.
 */

let pool: Pool;
before(async () => { if (!SKIP_DB) pool = await freshPool(); });
after(async () => { await pool?.end(); });

/** Runs `fn` the way PostgREST would: as the given role, with the given user in the JWT. Always rolled back. */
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

test('a signed-in person reads only their own attempts, code included', { skip: SKIP_DB }, async () => {
  const [a, b] = [await addUser(pool), await addUser(pool)];
  const mine = await enqueue(pool, a);
  const theirs = await enqueue(pool, b);
  const rows = await as('authenticated', a, async (c) => (await c.query('select id from public.attempts')).rows);
  assert.deepEqual(rows.map((r) => r.id), [mine]);
  assert.ok(!rows.some((r) => r.id === theirs));
});

test('a visitor who is not signed in reads no attempts at all', { skip: SKIP_DB }, async () => {
  await enqueue(pool, await addUser(pool));
  const result = await as('anon', null, async (c) => c.query('select id from public.attempts').then((r) => r.rows.length, () => 0));
  assert.equal(result, 0);
});

test('a browser cannot write, change or delete attempts', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  const outcome = async (sql: string, args: unknown[] = []) =>
    as('authenticated', u, async (c) => c.query(sql, args).then((r) => r.rowCount ?? 0, () => -1)); // -1: refused outright
  assert.ok((await outcome(`update public.attempts set verified = true, verdict = 'accepted' where id = $1`, [id])) <= 0, 'update');
  assert.ok((await outcome(`delete from public.attempts where id = $1`, [id])) <= 0, 'delete');
  assert.ok((await outcome(`insert into public.attempts (user_id, problem_id, language, code, verdict, passed, total, verified) values ($1, 'ab-sum', 'python', 'x', 'accepted', 3, 3, true)`, [u])) <= 0, 'insert');
  const { rows } = await pool.query('select verdict, verified from public.attempts where id = $1', [id]);
  assert.deepEqual(rows[0], { verdict: 'unavailable', verified: false }, 'the row was not touched');
});

test('the public feed never exposes who owns a row', { skip: SKIP_DB }, async () => {
  const { rows } = await pool.query(`select column_name from information_schema.columns where table_name = 'submission_feed'`);
  const cols = rows.map((r) => r.column_name);
  assert.ok(!cols.includes('user_id'), 'user_id is back in the feed');
  assert.ok(!cols.includes('code'), 'code is in the feed');
  assert.ok(cols.includes('is_mine'));
});

test('is_mine is true only for your own rows, and false for everyone else and for visitors', { skip: SKIP_DB }, async () => {
  const [a, b] = [await addUser(pool), await addUser(pool)];
  const mine = await enqueue(pool, a);
  const theirs = await enqueue(pool, b);
  await judge(pool, mine, 'accepted');

  const asA = await as('authenticated', a, async (c) => (await c.query('select id, is_mine from public.submission_feed')).rows);
  assert.equal(asA.find((r) => r.id === mine)?.is_mine, true);
  assert.equal(asA.find((r) => r.id === theirs)?.is_mine, false);

  const asB = await as('authenticated', b, async (c) => (await c.query('select id, is_mine from public.submission_feed')).rows);
  assert.equal(asB.find((r) => r.id === mine)?.is_mine, false);
  assert.equal(asB.find((r) => r.id === theirs)?.is_mine, true);

  const asVisitor = await as('anon', null, async (c) => (await c.query('select id, is_mine from public.submission_feed')).rows);
  assert.ok(asVisitor.length >= 2, 'the feed is public');
  assert.ok(asVisitor.every((r) => r.is_mine === false));
});

test('the worker functions cannot be called from a browser', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const id = await enqueue(pool, u);
  const calls = [
    `select public.claim_next_submission('x', 2)`,
    `select public.heartbeat_lease('${id}', 'x')`,
    `select public.complete_attempt('${id}', 'x', 'judged', 'accepted', 3, 3, 1, '')`,
    `select public.release_attempt('${id}', 'x')`,
    `select public.retry_attempt('${id}', 'x', 'm')`,
    `select public.mark_attempt_checking('${id}', 'x')`,
    `select public.enqueue_attempt('${u}', 'ab-sum', 'python', 'x', 'unavailable', 0, 3)`,
  ];
  for (const role of ['authenticated', 'anon'] as const) {
    for (const sql of calls) {
      const refused = await as(role, u, async (c) => c.query(sql).then(() => false, (e) => /permission denied/i.test(String(e))));
      assert.ok(refused, `${role} could run: ${sql}`);
    }
  }
});

test('hidden tests are unreadable from a browser', { skip: SKIP_DB }, async () => {
  await pool.query(`insert into public.hidden_tests (problem_id, tests) values ('ab-sum', '[{"input":"1 2","output":"3"}]') on conflict do nothing`);
  for (const role of ['authenticated', 'anon'] as const) {
    const rows = await as(role, null, async (c) => c.query('select * from public.hidden_tests').then((r) => r.rows.length, () => 0));
    assert.equal(rows, 0, `${role} can read hidden tests`);
  }
});
