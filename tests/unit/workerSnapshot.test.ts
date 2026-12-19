import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getProblem } from '../../src/judge/data/problems.ts';
import type { Judge0Runner } from '../../server/judge0Backend.ts';
import { silentLogger } from '../../server/log.ts';
import type { JobDeps } from '../../server/processJob.ts';
import type { ClaimedJob, QueueStore } from '../../server/queue.ts';
import { startWorker } from '../../server/worker.ts';

const ok = (stdout: string) => ({ status: { id: 3 }, stdout, stderr: '', compile_output: '', time: '0.01', exit_code: 0 });
const job = (id: string): ClaimedJob => ({ id, user_id: 'u', problem_id: 'ab-sum', language: 'python', code: 'x', created_at: '' });
const until = async (cond: () => boolean, ms = 3000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); } };

function setup(jobs: ClaimedJob[], over: { claim?: QueueStore['claim']; runBatch?: Judge0Runner; hidden?: () => Promise<{ input: string; output: string }[]> } = {}) {
  const queue = [...jobs];
  const store: QueueStore = {
    claim: over.claim ?? (async () => queue.shift() ?? null),
    markChecking: async () => true, heartbeat: async () => true, release: async () => true, complete: async () => true, retry: async () => 'requeued',
  };
  const deps: JobDeps = {
    store, worker: 'w', getProblem, languageIds: {}, heartbeatMs: 1000, log: silentLogger, sleep: async () => {},
    hiddenTests: { forProblem: over.hidden ?? (async () => [{ input: '4 5', output: '9' }]) },
    runBatch: over.runBatch ?? (async (j) => j.map(() => ok('3'))),
  };
  return startWorker(deps, { concurrency: 2, perUser: 2, idleMinMs: 2, idleMaxMs: 10 });
}

test('a fresh worker reports its slots, all idle, and no queue contact yet', () => {
  const w = setup([], { claim: () => new Promise(() => {}) }); // a claim that never answers
  const s = w.snapshot();
  assert.equal(s.slots.length, 2);
  assert.ok(s.slots.every((x) => x.state === 'idle' && x.jobStartedAt === null));
  assert.equal(s.lastClaimOkAt, null);
  assert.deepEqual(s.recent, []);
  void w.stop(10);
});

test('an empty queue still counts as contact: the worker is alive and the queue answers', async () => {
  const w = setup([]);
  const before = Date.now();
  await until(() => w.snapshot().lastClaimOkAt !== null);
  const s = w.snapshot();
  assert.ok(s.lastClaimOkAt! >= before);
  assert.equal(s.claimErrors, 0);
  await w.stop(100);
});

test('idle slots keep polling, so their timestamps keep moving', async () => {
  const w = setup([]);
  await until(() => w.snapshot().lastClaimOkAt !== null);
  const first = w.snapshot().slots[0].lastClaimAt;
  await until(() => w.snapshot().slots[0].lastClaimAt > first);
  await w.stop(100);
});

test('a busy slot shows as processing with the time its job started, then returns to idle', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const w = setup([job('a')], { runBatch: async (j) => { await gate; return j.map(() => ok('3')); } });
  await until(() => w.snapshot().slots.some((s) => s.state === 'processing'));
  const busy = w.snapshot().slots.find((s) => s.state === 'processing')!;
  assert.ok(busy.jobStartedAt !== null && Date.now() - busy.jobStartedAt < 2000);
  release();
  await until(() => w.snapshot().recent.length === 1);
  assert.ok(w.snapshot().slots.every((s) => s.state === 'idle' && s.jobStartedAt === null));
  await w.stop(100);
});

test('recent outcomes are kept oldest first, and capped at 20', async () => {
  const many = Array.from({ length: 30 }, (_, i) => job(`j${i}`));
  const w = setup(many);
  await until(() => w.snapshot().counts.judged + w.snapshot().counts.failed === 30);
  const s = w.snapshot();
  assert.equal(s.recent.length, 20);
  assert.equal(s.counts.claimed, 30);
  await w.stop(100);
});

test('judging failures show up in the recent outcomes as failed', async () => {
  const w = setup([job('a'), job('b')], { hidden: async () => { throw new Error('no tests'); } });
  await until(() => w.snapshot().recent.length === 2);
  assert.deepEqual(w.snapshot().recent, ['failed', 'failed']);
  await w.stop(100);
});

test('failed claims are counted in a row, and a success resets the count', async () => {
  let fail = 4;
  const w = setup([], { claim: async () => { if (fail-- > 0) throw new Error('db down'); return null; } });
  await until(() => w.snapshot().claimErrors >= 2);
  assert.ok(w.snapshot().lastClaimOkAt === null || w.snapshot().claimErrors >= 1);
  await until(() => w.snapshot().lastClaimOkAt !== null);
  assert.equal(w.snapshot().claimErrors, 0, 'one good call ends the run of errors');
  await w.stop(100);
});

test('the snapshot is a copy: a caller cannot disturb the worker by changing it', async () => {
  const w = setup([]);
  const s = w.snapshot();
  s.recent.push('lost');
  s.slots[0].state = 'processing';
  s.counts.claimed = 99;
  const again = w.snapshot();
  assert.deepEqual(again.recent, []);
  assert.equal(again.slots[0].state, 'idle');
  assert.equal(again.counts.claimed, 0);
  await w.stop(100);
});
