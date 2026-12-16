import { test, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { SKIP_DB, freshPool, addUser, enqueue, judge, claim, attempt, expireLease } from './db.ts';

/* Phase 1.1: the queue hands out work to many workers at once, fairly and without double claims (migration 0011). */

let pool: Pool;
before(async () => { if (!SKIP_DB) pool = await freshPool(); });
after(async () => { await pool?.end(); });
// Every test starts from an empty queue (users and ratings are irrelevant to it).
beforeEach(async () => { if (!SKIP_DB) await pool.query('truncate public.attempts cascade'); });

const users = (n: number) => Promise.all(Array.from({ length: n }, () => addUser(pool)));

test('one worker gets jobs oldest first', { skip: SKIP_DB }, async () => {
  const [a, b, c] = await users(3);
  const ids = [await enqueue(pool, a), await enqueue(pool, b), await enqueue(pool, c)];
  assert.equal((await claim(pool))?.id, ids[0]);
  assert.equal((await claim(pool))?.id, ids[1]);
  assert.equal((await claim(pool))?.id, ids[2]);
  assert.equal(await claim(pool), null, 'the queue is empty');
});

test('a running job does not block other people (the old global single-flight is gone)', { skip: SKIP_DB }, async () => {
  const us = await users(5);
  for (const u of us) await enqueue(pool, u);
  const got = [];
  for (let i = 0; i < 5; i++) got.push(await claim(pool, `w${i}`));
  assert.equal(new Set(got.map((g) => g?.id)).size, 5, 'five workers, five different jobs, none finished yet');
  const { rows } = await pool.query(`select count(*)::int as n from public.attempts where status = 'sending'`);
  assert.equal(rows[0].n, 5);
});

test('30 workers racing for 40 jobs never get the same job twice', { skip: SKIP_DB }, async () => {
  const us = await users(40);
  for (const u of us) await enqueue(pool, u);
  for (let round = 0; round < 3; round++) {
    const waiting = (await pool.query(`select count(*)::int as n from public.attempts where status = 'queued'`)).rows[0].n as number;
    // Each round: a burst of simultaneous claims on separate connections.
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => claim(pool, `w${round}-${i}`)));
    const ids = results.filter(Boolean).map((r) => r!.id);
    assert.equal(new Set(ids).size, ids.length, `round ${round}: a job was handed out twice`);
    if (waiting > 0) assert.ok(ids.length > 0, `round ${round}: nobody got any work although ${waiting} jobs were queued`);
    else assert.equal(ids.length, 0, `round ${round}: work was handed out from an empty queue`);
    // Finish what was claimed, so the next round has fresh work to fight over.
    for (const id of ids) await judge(pool, id, 'wrong_answer', 0);
  }
  const { rows } = await pool.query(`select count(*)::int as n from public.attempts where status = 'sending'`);
  assert.equal(rows[0].n, 0);
});

test('every queued job is eventually claimed exactly once under sustained contention', { skip: SKIP_DB }, async () => {
  const us = await users(60);
  const queued = new Set<string>();
  for (const u of us) queued.add(await enqueue(pool, u));
  const claimed: string[] = [];
  // 8 workers loop until the queue is dry, finishing each job as they go.
  await Promise.all(Array.from({ length: 8 }, async (_, w) => {
    for (let idle = 0; idle < 3; ) {
      const job = await claim(pool, `loop${w}`);
      if (!job) { idle++; continue; }
      idle = 0;
      claimed.push(job.id);
      await judge(pool, job.id, 'wrong_answer', 0);
    }
  }));
  assert.equal(new Set(claimed).size, claimed.length, 'a job was judged twice');
  assert.deepEqual([...claimed].sort(), [...queued].sort(), 'some job was never claimed');
});

test('one person never has more than the per-user cap running, even when workers race', { skip: SKIP_DB }, async () => {
  const [a] = await users(1);
  for (let i = 0; i < 6; i++) await enqueue(pool, a);
  await Promise.all(Array.from({ length: 20 }, (_, i) => claim(pool, `r${i}`, 2)));
  const running = async () => (await pool.query(`select count(*)::int as n from public.attempts where status = 'sending'`)).rows[0].n as number;
  assert.ok((await running()) <= 2, 'the cap was beaten by a race');
  // A worker that lost the race simply polls again: the cap fills up, never past it.
  await claim(pool, 'poll', 2);
  await claim(pool, 'poll', 2);
  assert.equal(await running(), 2);
});

test('a person with a long backlog does not starve everyone else', { skip: SKIP_DB }, async () => {
  const [heavy, light] = await users(2);
  for (let i = 0; i < 6; i++) await enqueue(pool, heavy);
  const lightJob = await enqueue(pool, light); // queued AFTER all six of heavy's
  const first = await claim(pool, 'w1', 1);
  const second = await claim(pool, 'w2', 1); // heavy is at its cap of 1, so the next job must be light's
  assert.equal(first?.user_id, heavy);
  assert.equal(second?.id, lightJob);
});

test('a higher priority job goes first', { skip: SKIP_DB }, async () => {
  const [a, b] = await users(2);
  await enqueue(pool, a);
  const urgent = await enqueue(pool, b);
  await pool.query('update public.attempts set priority = 10 where id = $1', [urgent]);
  assert.equal((await claim(pool))?.id, urgent);
});

test('a job whose worker died is put back with its place, and fails after three retries', { skip: SKIP_DB }, async () => {
  const [a, b] = await users(2);
  const first = await enqueue(pool, a);
  const later = await enqueue(pool, b);
  assert.equal((await claim(pool, 'dies'))?.id, first);
  for (let retry = 1; retry <= 3; retry++) {
    await expireLease(pool, first);
    const again = await claim(pool, `w${retry}`, 2);
    assert.equal(again?.id, first, `retry ${retry}: the old job keeps its place ahead of later submissions`);
    assert.equal((await attempt(pool, first)).retry_count, retry);
  }
  await expireLease(pool, first);
  const next = await claim(pool, 'w9', 2);
  assert.equal(next?.id, later, 'the fourth expiry gives up on the old job and moves on');
  const dead = await attempt(pool, first);
  assert.equal(dead.status, 'failed');
  assert.equal(dead.verdict, 'unavailable');
  assert.equal(dead.verified, false, 'a failed judge run must never count');
});

test('a job stuck without any lease is recovered, not stuck forever', { skip: SKIP_DB }, async () => {
  const [a] = await users(1);
  const id = await enqueue(pool, a);
  await pool.query(`update public.attempts set status = 'checking', lease_until = null where id = $1`, [id]);
  assert.equal((await claim(pool))?.id, id);
});

test('heartbeats extend only the lease the caller still holds', { skip: SKIP_DB }, async () => {
  const [a] = await users(1);
  const id = await enqueue(pool, a);
  await claim(pool, 'owner');
  await pool.query(`update public.attempts set lease_until = now() + interval '5 seconds' where id = $1`, [id]);
  const beat = async (worker: string | null) =>
    (await pool.query('select public.heartbeat_lease($1, $2) as ok', [id, worker])).rows[0].ok as boolean;
  assert.equal(await beat('someone-else'), false, 'a stranger cannot extend the lease');
  assert.ok(new Date((await attempt(pool, id)).lease_until).getTime() < Date.now() + 10_000, 'the lease was not touched');
  assert.equal(await beat('owner'), true);
  assert.ok(new Date((await attempt(pool, id)).lease_until).getTime() > Date.now() + 60_000, 'the owner extended it');
  // A zombie: its lease expired, the job went to another worker. Its heartbeat must fail.
  await expireLease(pool, id);
  assert.equal((await claim(pool, 'new-owner'))?.id, id);
  assert.equal(await beat('owner'), false, 'the old worker lost the job');
  assert.equal(await beat('new-owner'), true);
});

test('finished and failed jobs are never handed out', { skip: SKIP_DB }, async () => {
  const [a, b] = await users(2);
  const done = await enqueue(pool, a);
  await judge(pool, done, 'accepted');
  const failed = await enqueue(pool, b);
  await pool.query(`update public.attempts set status = 'failed' where id = $1`, [failed]);
  assert.equal(await claim(pool), null);
});
