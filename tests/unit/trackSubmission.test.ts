import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackSubmission, type RealtimeState, type TrackDeps, type TrackedSubmission } from '../../src/lib/sync/trackSubmission.ts';

const queued: TrackedSubmission = { id: 's1', status: 'queued', verdict: 'unavailable', passed: 0, total: 0, maxTimeMs: 0, message: '', at: 1, queuePosition: 3 };
const judged: TrackedSubmission = { ...queued, status: 'judged', verdict: 'accepted', passed: 3, total: 3, maxTimeMs: 20, message: 'All tests passed.', queuePosition: 0 };
const opts = { maxMs: 2000, fastPollMs: 15, queuedPollMs: 400, runningPollMs: 400 };

/** A controllable stand-in for the realtime channel. */
function channel() {
  let onRow: (r: Partial<TrackedSubmission>) => void = () => {};
  let onState: (s: RealtimeState) => void = () => {};
  const state = { opened: 0, closed: 0 };
  const subscribe: NonNullable<TrackDeps['subscribe']> = (_id, row, st) => {
    state.opened++;
    onRow = row;
    onState = st;
    return () => { state.closed++; };
  };
  return { subscribe, state, push: (r: Partial<TrackedSubmission>) => onRow(r), join: () => onState('subscribed'), fail: () => onState('failed') };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('without realtime it polls quickly until the submission is finished', async () => {
  let polls = 0;
  const out = await trackSubmission(queued, opts, { fetchStatus: async () => (++polls >= 4 ? judged : { ...queued, status: 'checking' }) });
  assert.equal(out.status, 'judged');
  assert.equal(polls, 4);
});

test('a pushed result finishes the wait immediately, long before the next poll', async () => {
  const ch = channel();
  const t = Date.now();
  const done = trackSubmission(queued, opts, { subscribe: ch.subscribe, fetchStatus: async () => ({ ...queued, status: 'checking' }) });
  await sleep(20);
  ch.join();
  await sleep(20);
  ch.push({ status: 'judged', verdict: 'accepted', passed: 3, total: 3, maxTimeMs: 20, message: 'All tests passed.' });
  const out = await done;
  assert.equal(out.verdict, 'accepted');
  assert.ok(Date.now() - t < 300, `waited ${Date.now() - t} ms; it should not have waited for the 400 ms safety poll`);
  assert.equal(ch.state.closed, 1, 'the channel is closed afterwards');
});

test('a pushed update keeps the queue position from the server and takes every other field from the push', async () => {
  const ch = channel();
  const seen: string[] = [];
  const done = trackSubmission(queued, { ...opts, onProgress: (p) => seen.push(`${p.status}:${p.queuePosition}`) }, { subscribe: ch.subscribe, fetchStatus: async () => ({ ...queued, status: 'queued', queuePosition: 2 }) });
  await sleep(20);
  ch.join();
  ch.push({ status: 'checking', queuePosition: 99 } as Partial<TrackedSubmission>); // a stray queuePosition must be ignored
  await sleep(20);
  ch.push({ status: 'judged', verdict: 'wrong_answer', passed: 1, total: 3 });
  const out = await done;
  assert.equal(out.verdict, 'wrong_answer');
  assert.ok(seen.includes('checking:2') || seen.includes('checking:3'), `progress was ${seen.join(' ')}`);
  assert.ok(!seen.some((s) => s.endsWith(':99')));
});

test('a channel that fails or never joins costs nothing but speed: it polls fast', async () => {
  for (const mode of ['never-joins', 'fails'] as const) {
    const ch = channel();
    let polls = 0;
    const done = trackSubmission(queued, opts, { subscribe: ch.subscribe, fetchStatus: async () => (++polls >= 5 ? judged : { ...queued, status: 'checking' }) });
    if (mode === 'fails') ch.fail();
    const t = Date.now();
    const out = await done;
    assert.equal(out.status, 'judged', mode);
    assert.ok(Date.now() - t < 400, `${mode}: fell back too slowly (${Date.now() - t} ms)`);
    assert.equal(ch.state.closed, 1);
  }
});

test('a channel that drops mid-way falls back to fast polling', async () => {
  const ch = channel();
  let polls = 0;
  const done = trackSubmission(queued, opts, { subscribe: ch.subscribe, fetchStatus: async () => (++polls >= 6 ? judged : { ...queued, status: 'checking' }) });
  ch.join();
  await sleep(10);
  ch.fail();
  const t = Date.now();
  assert.equal((await done).status, 'judged');
  assert.ok(Date.now() - t < 400);
});

test('the job finishing before the channel joined is still caught (immediate look after subscribing)', async () => {
  const ch = channel();
  const out = await trackSubmission(queued, opts, { subscribe: ch.subscribe, fetchStatus: async () => judged });
  assert.equal(out.status, 'judged');
});

test('a late, older server answer never undoes a result that was already pushed', async () => {
  const ch = channel();
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let calls = 0;
  const fetchStatus = async () => {
    if (++calls === 1) return { ...queued, status: 'checking' as const }; // the immediate look
    await gate; // a slow poll still in flight when the push arrives
    return { ...queued, status: 'checking' as const };
  };
  const done = trackSubmission(queued, { ...opts, fastPollMs: 5 }, { subscribe: ch.subscribe, fetchStatus });
  await sleep(30);
  ch.push({ status: 'judged', verdict: 'accepted', passed: 3, total: 3 });
  release();
  const out = await done;
  assert.equal(out.status, 'judged');
  assert.equal(out.verdict, 'accepted');
});

test('it gives up at the deadline and returns the unfinished state', async () => {
  const ch = channel();
  const t = Date.now();
  const out = await trackSubmission(queued, { ...opts, maxMs: 80 }, { subscribe: ch.subscribe, fetchStatus: async () => ({ ...queued, status: 'checking' }) });
  assert.equal(out.status, 'checking');
  assert.ok(Date.now() - t < 400);
  assert.equal(ch.state.closed, 1);
});

test('failed requests are tolerated', async () => {
  let n = 0;
  const out = await trackSubmission(queued, opts, { fetchStatus: async () => { if (++n < 3) throw new Error('offline'); return judged; } });
  assert.equal(out.status, 'judged');
});

test('the channel is closed even when polling throws unexpectedly', async () => {
  const ch = channel();
  await trackSubmission(queued, { ...opts, maxMs: 40 }, { subscribe: ch.subscribe, fetchStatus: async () => { throw new Error('x'); } });
  assert.equal(ch.state.closed, 1);
});
