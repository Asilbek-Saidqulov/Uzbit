import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJudgeBreaker } from '../../server/judgeBreaker.ts';
import type { Logger } from '../../server/log.ts';

const settle = async () => { for (let i = 0; i < 10; i++) await new Promise<void>((r) => setImmediate(r)); };

/** A breaker with no real waiting: sleeps are recorded and end at once, probes answer from a list (the last answer repeats). */
function rig(answers: (boolean | 'throw')[] = [true], options = { failureThreshold: 3, probeMinMs: 100, probeMaxMs: 800 }) {
  const delays: number[] = [];
  const events: string[] = [];
  let probes = 0;
  let clock = 5_000;
  const log: Logger = (_level, event) => { events.push(event); };
  const breaker = createJudgeBreaker(
    {
      probe: async () => {
        const a = answers[Math.min(probes++, answers.length - 1)];
        if (a === 'throw') throw new Error('probe blew up');
        return a;
      },
      log,
      now: () => clock,
      random: () => 0,
      sleep: async (ms) => { delays.push(ms); clock += ms; await Promise.resolve(); },
    },
    options
  );
  return { breaker, delays, events, probes: () => probes };
}

test('failures in a row open it; a success in between starts the count again', () => {
  const { breaker } = rig();
  breaker.failure('a'); breaker.failure('b');
  assert.equal(breaker.snapshot().state, 'closed');
  breaker.success();
  breaker.failure('c'); breaker.failure('d');
  assert.equal(breaker.snapshot().state, 'closed', 'two since the last success is not enough');
  breaker.failure('e');
  assert.equal(breaker.snapshot().state, 'open');
  assert.equal(breaker.snapshot().lastReason, 'e');
  assert.equal(breaker.snapshot().opened, 1);
});

test('ready() answers at once while closed', async () => {
  const { breaker } = rig();
  assert.equal(await breaker.ready(), true);
});

test('while open ready() waits; a successful probe lets everyone through (half open)', async () => {
  const { breaker, events } = rig([false, true]);
  breaker.failure('x'); breaker.failure('x'); breaker.failure('x');
  const woken: boolean[] = [];
  void breaker.ready().then((v) => woken.push(v));
  void breaker.ready().then((v) => woken.push(v));
  await settle();
  assert.deepEqual(woken, [true, true]);
  assert.equal(breaker.snapshot().state, 'half_open');
  assert.equal(breaker.snapshot().probes, 2, 'one failed probe, one good');
  assert.deepEqual(events, ['judge_breaker_opened', 'judge_breaker_probe_failed', 'judge_breaker_half_open']);
});

test('probe delays double up to the cap', async () => {
  const { breaker, delays } = rig([false, false, false, false, false, true]);
  for (let i = 0; i < 3; i++) breaker.failure('x');
  await settle();
  assert.deepEqual(delays, [100, 200, 400, 800, 800, 800]);
});

test('jitter only ever lengthens the delay, by at most 20%', async () => {
  const delays: number[] = [];
  const breaker = createJudgeBreaker({ probe: async () => true, log: () => {}, random: () => 1, sleep: async (ms) => { delays.push(ms); } }, { failureThreshold: 1, probeMinMs: 1000, probeMaxMs: 30000 });
  breaker.failure('x');
  await settle();
  assert.deepEqual(delays, [1200]);
});

test('a probe that throws counts as down', async () => {
  const { breaker } = rig(['throw', true]);
  for (let i = 0; i < 3; i++) breaker.failure('x');
  await settle();
  assert.equal(breaker.snapshot().state, 'half_open');
  assert.equal(breaker.snapshot().probes, 2);
});

test('half open: the first success closes it, and one failure reopens it at once', async () => {
  const { breaker } = rig([true, true]);
  for (let i = 0; i < 3; i++) breaker.failure('x');
  await settle();
  assert.equal(breaker.snapshot().state, 'half_open');
  breaker.failure('still sick'); // a single failure, not three
  assert.equal(breaker.snapshot().state, 'open');
  assert.equal(breaker.snapshot().opened, 1, 'the same outage, not a new one');
  await settle();
  assert.equal(breaker.snapshot().state, 'half_open');
  breaker.success();
  assert.equal(breaker.snapshot().state, 'closed');
  assert.equal(breaker.snapshot().openSince, null);
});

test('failures reported while already open (jobs that were in flight) change nothing', async () => {
  const { breaker, events } = rig([false]);
  for (let i = 0; i < 3; i++) breaker.failure('x');
  breaker.failure('late 1'); breaker.failure('late 2');
  assert.equal(events.filter((e) => e === 'judge_breaker_opened').length, 1);
  assert.equal(breaker.snapshot().opened, 1);
  breaker.stop();
});

test('openSince is when it opened, and is kept while half open', async () => {
  const { breaker } = rig([true]);
  for (let i = 0; i < 3; i++) breaker.failure('x');
  assert.equal(breaker.snapshot().openSince, 5_000);
  await settle();
  assert.equal(breaker.snapshot().state, 'half_open');
  assert.equal(breaker.snapshot().openSince, 5_000);
});

test('a waiter whose signal aborts is released with false and does not linger', async () => {
  const { breaker } = rig([false]);
  for (let i = 0; i < 3; i++) breaker.failure('x');
  const ctl = new AbortController();
  const waiting = breaker.ready(ctl.signal);
  ctl.abort();
  assert.equal(await waiting, false);
  assert.equal(await breaker.ready(ctl.signal), false, 'an aborted signal never waits');
  breaker.stop();
});

test('stop() releases everyone with false and ends the probing', async () => {
  const { breaker, probes } = rig([false]);
  for (let i = 0; i < 3; i++) breaker.failure('x');
  const waiting = breaker.ready();
  breaker.stop();
  assert.equal(await waiting, false);
  const seen = probes();
  await settle();
  assert.equal(probes(), seen, 'no probes after stop');
  assert.equal(await breaker.ready(), false);
});

test('closing is logged, with how long the judge was down', async () => {
  const { breaker, events } = rig([true]);
  for (let i = 0; i < 3; i++) breaker.failure('x');
  await settle();
  breaker.success();
  assert.deepEqual(events, ['judge_breaker_opened', 'judge_breaker_half_open', 'judge_breaker_closed']);
});
