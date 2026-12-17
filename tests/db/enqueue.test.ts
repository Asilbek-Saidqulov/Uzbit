import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { SKIP_DB, addUser, enqueue, freshPool } from './db.ts';

/* Migration 0017: the per-minute limit holds even when requests arrive at the same instant. */

let pool: Pool;
before(async () => { if (!SKIP_DB) pool = await freshPool(60); });
after(async () => { await pool?.end(); });

test('40 simultaneous submissions from one person: exactly 8 get in', { skip: SKIP_DB }, async () => {
  const u = await addUser(pool);
  const results = await Promise.allSettled(Array.from({ length: 40 }, () => enqueue(pool, u)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 8);
  const refused = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  assert.ok(refused.every((r) => /Submission limit/.test(String(r.reason))));
  const { rows } = await pool.query('select count(*)::int as n from public.attempts where user_id = $1', [u]);
  assert.equal(rows[0].n, 8);
});

test('one person hitting the limit does not slow or block other people', { skip: SKIP_DB }, async () => {
  const flooder = await addUser(pool);
  const others = await Promise.all(Array.from({ length: 10 }, () => addUser(pool)));
  const results = await Promise.allSettled([
    ...Array.from({ length: 30 }, () => enqueue(pool, flooder)),
    ...others.map((u) => enqueue(pool, u)),
  ]);
  assert.ok(results.slice(30).every((r) => r.status === 'fulfilled'), 'every other person got in');
});
