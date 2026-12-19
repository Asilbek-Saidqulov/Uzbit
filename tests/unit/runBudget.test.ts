import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRunBudget } from '../../server/runBudget.ts';

const tick = () => new Promise<void>((r) => setImmediate(r));

test('room is given at once while there is some, and the numbers add up', async () => {
  const b = createRunBudget(10);
  const a = await b.acquire(4);
  const c = await b.acquire(6);
  assert.ok(a && c);
  assert.deepEqual(b.stats(), { capacity: 10, inUse: 10, waiting: 0 });
  a.release();
  assert.deepEqual(b.stats(), { capacity: 10, inUse: 6, waiting: 0 });
});

test('a batch that does not fit waits, and is served as soon as room is released', async () => {
  const b = createRunBudget(4);
  const first = (await b.acquire(3))!;
  let got = false;
  const second = b.acquire(2).then((l) => { got = true; return l; });
  await tick();
  assert.equal(got, false);
  assert.equal(b.stats().waiting, 1);
  first.release();
  const lease = await second;
  assert.ok(lease);
  assert.deepEqual(b.stats(), { capacity: 4, inUse: 2, waiting: 0 });
});

test('first come, first served: a big batch at the head is never overtaken by a small one behind it', async () => {
  const b = createRunBudget(10);
  const hold = (await b.acquire(8))!;
  const order: string[] = [];
  const big = b.acquire(5).then((l) => { order.push('big'); return l; });
  const small = b.acquire(1).then((l) => { order.push('small'); return l; }); // would fit right now, but must wait its turn
  await tick();
  assert.deepEqual(order, []);
  hold.release();
  await Promise.all([big, small]);
  assert.deepEqual(order, ['big', 'small']);
});

test('a batch bigger than the whole budget gets the whole budget, so it can still run', async () => {
  const b = createRunBudget(5);
  const lease = await b.acquire(20);
  assert.ok(lease);
  assert.equal(b.stats().inUse, 5);
});

test('releasing twice gives room back once', async () => {
  const b = createRunBudget(5);
  const lease = (await b.acquire(3))!;
  lease.release();
  lease.release();
  assert.equal(b.stats().inUse, 0);
  const other = (await b.acquire(5))!;
  lease.release(); // a stale lease must not free someone else's room
  assert.equal(b.stats().inUse, 5);
  other.release();
});

test('a waiter whose job was taken away gives up its place, and the one behind it is served', async () => {
  const b = createRunBudget(4);
  const hold = (await b.acquire(4))!;
  const ctl = new AbortController();
  const abandoned = b.acquire(3, { signal: ctl.signal });
  const behind = b.acquire(1);
  await tick();
  ctl.abort();
  assert.equal(await abandoned, null);
  assert.equal(b.stats().waiting, 1);
  hold.release();
  assert.ok(await behind);
  assert.equal(b.stats().inUse, 1, 'nothing was held for the abandoned waiter');
});

test('an already-aborted signal gets null and holds nothing', async () => {
  const b = createRunBudget(4);
  const ctl = new AbortController();
  ctl.abort();
  assert.equal(await b.acquire(2, { signal: ctl.signal }), null);
  assert.deepEqual(b.stats(), { capacity: 4, inUse: 0, waiting: 0 });
});

test('aborting after the room was granted changes nothing', async () => {
  const b = createRunBudget(4);
  const ctl = new AbortController();
  const lease = await b.acquire(2, { signal: ctl.signal });
  ctl.abort();
  assert.ok(lease);
  assert.equal(b.stats().inUse, 2);
});

test('holdFor keeps the room for a while, then gives it back', async () => {
  const b = createRunBudget(4);
  const lease = (await b.acquire(4))!;
  lease.holdFor(40);
  assert.equal(b.stats().inUse, 4);
  const next = b.acquire(1);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(b.stats().waiting, 1, 'still held');
  // The hold timer is unref'd on purpose (it must never keep a process alive), so keep an ordinary timer running here.
  const [served] = await Promise.all([next, new Promise((r) => setTimeout(r, 80))]);
  assert.ok(served, 'served once the hold ended');
  assert.equal(b.stats().inUse, 1);
});

test('releasing before a hold ends cancels the hold, and holdFor(0) releases at once', async () => {
  const b = createRunBudget(4);
  const a = (await b.acquire(2))!;
  a.holdFor(30);
  a.release();
  assert.equal(b.stats().inUse, 0);
  const c = (await b.acquire(4))!;
  await new Promise((r) => setTimeout(r, 50)); // the cancelled hold must not free c's room
  assert.equal(b.stats().inUse, 4);
  c.holdFor(0);
  assert.equal(b.stats().inUse, 0);
});

test('a capacity of zero or less still lets one run at a time', async () => {
  assert.equal(createRunBudget(0).stats().capacity, 1);
  assert.equal(createRunBudget(-5).stats().capacity, 1);
});
