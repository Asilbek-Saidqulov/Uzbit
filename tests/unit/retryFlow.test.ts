import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getProblem } from '../../src/judge/data/problems.ts';
import { judgeOnServer, type ServerResult } from '../../src/judge/engine/serverJudge.ts';
import type { JudgeProblem } from '../../src/judge/types.ts';
import { createJudgeBreaker } from '../../server/judgeBreaker.ts';
import { silentLogger } from '../../server/log.ts';
import { restQueueStore, type ClaimedJob, type Completion, type QueueStore } from '../../server/queue.ts';
import { createRunBudget } from '../../server/runBudget.ts';
import { RestError, type Rest } from '../../server/supabaseRest.ts';
import { startWorker, type WorkerHandle } from '../../server/worker.ts';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 2000) { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) throw new Error('timed out waiting'); await wait(5); } }

/* ---------- which "unavailable" results can be retried ---------- */

const problem = getProblem('ab-sum') as JudgeProblem;
const judge = (over: Partial<Parameters<typeof judgeOnServer>[0]>): Promise<ServerResult> =>
  judgeOnServer({ problem, tests: problem.tests, code: 'x', language: 'javascript', languageId: 63, runBatch: async () => null, ...over });

test('an unreachable judge, and one that fails inside, are retryable; a problem that cannot be judged is not', async () => {
  const unreachable = await judge({ runBatch: async () => null });
  assert.deepEqual([unreachable.verdict, unreachable.retryable], ['unavailable', true]);
  const threw = await judge({ runBatch: async () => { throw new Error('x'); } });
  assert.deepEqual([threw.verdict, threw.retryable], ['unavailable', true]);
  const internal = await judge({ runBatch: async (jobs) => jobs.map(() => ({ status: { id: 13 }, stdout: '', stderr: '', compile_output: '', time: '0', exit_code: null })) });
  assert.deepEqual([internal.verdict, internal.retryable], ['unavailable', true]);
  const none = await judge({ tests: [] });
  assert.deepEqual([none.verdict, none.retryable], ['unavailable', undefined]);
  const tooMany = await judge({ tests: Array.from({ length: 21 }, (_, i) => ({ input: `${i} 1`, output: String(i + 1) })) });
  assert.deepEqual([tooMany.verdict, tooMany.retryable], ['unavailable', undefined]);
});

test('a real verdict is never marked retryable', async () => {
  const wrong = await judge({ runBatch: async (jobs) => jobs.map(() => ({ status: { id: 3 }, stdout: '999', stderr: '', compile_output: '', time: '0.01', exit_code: 0 })) });
  assert.equal(wrong.verdict, 'wrong_answer');
  assert.equal(wrong.retryable, undefined);
});

/* ---------- the queue store ---------- */

function recordingRest(behave: (fn: string, args: Record<string, unknown>) => unknown) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const rest: Rest = { rpc: (async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return behave(fn, args); }) as Rest['rpc'], select: async () => [] as never };
  return { rest, calls };
}

test('retry calls retry_attempt and passes its answer through', async () => {
  for (const answer of ['requeued', 'failed', 'lost'] as const) {
    const { rest, calls } = recordingRest(() => answer);
    assert.equal(await restQueueStore(rest).retry('id', 'w', { message: 'busy', total: 9 }), answer);
    assert.deepEqual(calls, [{ fn: 'retry_attempt', args: { p_id: 'id', p_worker: 'w', p_message: 'busy' } }]);
  }
});

test('before migration 0018 a retry falls back to saving "unavailable", keeping the test count, and the missing function is not asked for again', async () => {
  const { rest, calls } = recordingRest((fn) => { if (fn === 'retry_attempt') throw new RestError(404, 'no such function'); return true; });
  const store = restQueueStore(rest);
  assert.equal(await store.retry('a', 'w', { message: 'busy', total: 9 }), 'failed');
  const saved = calls.find((c) => c.fn.startsWith('complete_attempt'))!;
  assert.equal(saved.args.p_status, 'failed');
  assert.equal(saved.args.p_verdict, 'unavailable');
  assert.equal(saved.args.p_total, 9);
  assert.equal(saved.args.p_message, 'busy');
  const before = calls.length;
  await store.retry('b', 'w', { message: 'busy', total: 9 });
  assert.ok(!calls.slice(before).some((c) => c.fn === 'retry_attempt'));
});

test('the fallback reports "lost" when the old save says the job is no longer ours', async () => {
  const { rest } = recordingRest((fn) => { if (fn === 'retry_attempt') throw new RestError(404, 'x'); return false; });
  assert.equal(await restQueueStore(rest).retry('a', 'w', { message: 'm', total: 1 }), 'lost');
});

test('any other error, or an answer nobody expects, is thrown so the save is retried', async () => {
  await assert.rejects(restQueueStore(recordingRest(() => { throw new RestError(500, 'boom'); }).rest).retry('a', 'w', { message: 'm', total: 1 }), RestError);
  await assert.rejects(restQueueStore(recordingRest(() => 'maybe').rest).retry('a', 'w', { message: 'm', total: 1 }), /retry_attempt answered/);
});

/* ---------- the worker and the circuit breaker ---------- */

function workerRig(opts: { claim?: QueueStore['claim']; threshold?: number } = {}) {
  let probeUp = false;
  const breaker = createJudgeBreaker({ probe: async () => probeUp, log: () => {} }, { failureThreshold: opts.threshold ?? 1, probeMinMs: 15, probeMaxMs: 30 });
  const seen = { claims: 0, released: [] as string[], batches: 0, completed: 0 };
  const store: QueueStore = {
    claim: opts.claim ?? (async () => { seen.claims++; return null; }),
    markChecking: async () => true,
    heartbeat: async () => true,
    complete: async () => { seen.completed++; return true; },
    release: async (id) => { seen.released.push(id); return true; },
    retry: async () => 'requeued',
  };
  const budget = createRunBudget(8);
  const handle: WorkerHandle = startWorker(
    {
      store, hiddenTests: { forProblem: async () => [] }, runBatch: async () => { seen.batches++; return null; }, getProblem, languageIds: {},
      worker: 'w', heartbeatMs: 1000, log: silentLogger, breaker, budget,
    },
    { concurrency: 2, perUser: 2, idleMinMs: 5, idleMaxMs: 10 }
  );
  return { handle, breaker, seen, budget, up: () => { probeUp = true; } };
}

test('while the judge is failing the worker claims nothing, shows its slots as paused, and resumes when the judge is back', async () => {
  const { handle, breaker, seen, up } = workerRig();
  await until(() => seen.claims > 3);
  breaker.failure('judge down');
  await until(() => handle.snapshot().slots.every((s) => s.state === 'paused'));
  await wait(20); // let any claim that was already in flight finish
  const frozen = seen.claims;
  await wait(100);
  assert.equal(seen.claims, frozen, 'no claims while open');
  assert.equal(handle.snapshot().judge?.breaker?.state, 'open');
  up();
  await until(() => seen.claims > frozen + 2);
  assert.ok(handle.snapshot().slots.every((s) => s.state !== 'paused'));
  await handle.stop(500);
  breaker.stop();
});

test('a job claimed at the moment the breaker opens is handed straight back, untouched, and does not use a retry', async () => {
  const job: ClaimedJob = { id: 'j1', user_id: 'u', problem_id: 'ab-sum', language: 'javascript', code: 'x', created_at: '' };
  let given = false;
  let rig!: ReturnType<typeof workerRig>;
  rig = workerRig({ claim: async () => { await wait(5); /* the worker starts claiming before `rig` is assigned */ if (given) return null; given = true; rig.breaker.failure('down'); return job; } });
  await until(() => rig.seen.released.length === 1);
  assert.deepEqual(rig.seen.released, ['j1']);
  assert.equal(rig.seen.batches, 0, 'the judge was never asked');
  assert.equal(rig.handle.counts().claimed, 0, 'it was never counted as taken');
  await rig.handle.stop(500);
  rig.breaker.stop();
});

test('stopping while paused returns promptly', async () => {
  const { handle, breaker, seen } = workerRig();
  await until(() => seen.claims > 1);
  breaker.failure('down');
  await until(() => handle.snapshot().slots.every((s) => s.state === 'paused'));
  const started = Date.now();
  await handle.stop(2000);
  assert.ok(Date.now() - started < 500, 'did not wait out the grace period');
  breaker.stop();
});

test('the worker snapshot carries the breaker and the run budget, or nothing when there are none', async () => {
  const { handle, breaker, budget } = workerRig();
  const judgeSide = handle.snapshot().judge!;
  assert.equal(judgeSide.breaker?.state, 'closed');
  assert.deepEqual(judgeSide.budget, budget.stats());
  await handle.stop(500);
  breaker.stop();

  const bare = startWorker({ store: { claim: async () => null, markChecking: async () => true, heartbeat: async () => true, complete: async () => true, release: async () => true, retry: async () => 'requeued' }, hiddenTests: { forProblem: async () => [] }, runBatch: async () => null, getProblem, languageIds: {}, worker: 'w', heartbeatMs: 1000, log: silentLogger }, { concurrency: 1, perUser: 1, idleMinMs: 5, idleMaxMs: 10 });
  assert.equal(bare.snapshot().judge, undefined);
  await bare.stop(500);
});

test('retried jobs are counted in the worker totals', async () => {
  const job: ClaimedJob = { id: 'j', user_id: 'u', problem_id: 'ab-sum', language: 'javascript', code: 'x', created_at: '' };
  let given = false;
  const handle = startWorker(
    { store: { claim: async () => (given ? null : ((given = true), job)), markChecking: async () => true, heartbeat: async () => true, complete: async () => true, release: async () => true, retry: async () => 'requeued' }, hiddenTests: { forProblem: async () => [] }, runBatch: async () => null, getProblem, languageIds: {}, worker: 'w', heartbeatMs: 1000, log: silentLogger, sleep: async () => {} },
    { concurrency: 1, perUser: 1, idleMinMs: 5, idleMaxMs: 10 }
  );
  await until(() => handle.counts().retried === 1);
  assert.deepEqual(handle.snapshot().recent, ['retried']);
  await handle.stop(500);
});

void (null as unknown as Completion);
