import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getProblem } from '../../src/judge/data/problems.ts';
import type { JudgeProblem } from '../../src/judge/types.ts';
import type { Judge0Config } from '../../server/config.ts';
import { createJudgeInfo } from '../../server/judgeInfo.ts';
import { silentLogger } from '../../server/log.ts';
import { processJob, type JobDeps } from '../../server/processJob.ts';
import { restQueueStore, type ClaimedJob, type Completion, type QueueStore } from '../../server/queue.ts';
import { REJUDGE_USAGE, parseRejudgeArgs } from '../../server/rejudgeArgs.ts';
import { RestError, type Rest } from '../../server/supabaseRest.ts';
import { testSetHash } from '../../server/testSet.ts';

/* ---------- test set hash ---------- */

const T = (input: string, output: string) => ({ input, output });

test('the test-set hash is stable and sensitive to every change', () => {
  const base = [T('1 2', '3'), T('4 5', '9')];
  const h = testSetHash(base);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(testSetHash([T('1 2', '3'), T('4 5', '9')]), h, 'same tests, same hash');
  assert.notEqual(testSetHash([T('1 2', '3'), T('4 5', '10')]), h, 'an output changed');
  assert.notEqual(testSetHash([T('1 3', '3'), T('4 5', '9')]), h, 'an input changed');
  assert.notEqual(testSetHash([T('4 5', '9'), T('1 2', '3')]), h, 'order changed');
  assert.notEqual(testSetHash([T('1 2', '3')]), h, 'a test was removed');
  assert.notEqual(testSetHash([...base, T('7 8', '15')]), h, 'a test was added');
});

test('the hash cannot be fooled by moving text between an input and its output', () => {
  assert.notEqual(testSetHash([T('ab', 'c')]), testSetHash([T('a', 'bc')]));
  assert.notEqual(testSetHash([T('a', 'b'), T('c', 'd')]), testSetHash([T('a', 'bc'), T('', 'd')]));
  assert.notEqual(testSetHash([T('é', '1')]), testSetHash([T('e', '1')]));
});

/* ---------- judge info ---------- */

const cfg: Judge0Config = { kind: 'self-hosted', baseUrl: 'https://j', headers: { 'X-Auth-Token': 'SUPER-SECRET' }, pollIntervalMs: 1, deadlineMs: 1000 };
const aboutFetch = (version: unknown, calls = { n: 0 }): typeof fetch => (async () => { calls.n++; return new Response(JSON.stringify({ version }), { status: 200 }); }) as unknown as typeof fetch;

test('judge info names the backend, Judge0 version, worker and build, and never a secret', async () => {
  const info = await createJudgeInfo(cfg, { worker: 'render-1', env: { RENDER_GIT_COMMIT: '0123456789abcdef0123' }, fetchImpl: aboutFetch('1.13.1') })();
  assert.deepEqual(info, { backend: 'self-hosted', judge0: '1.13.1', worker: 'render-1', build: '0123456789ab' });
  assert.ok(!JSON.stringify(info).includes('SUPER-SECRET'));
});

test('the Judge0 version is looked up once and remembered', async () => {
  const calls = { n: 0 };
  const get = createJudgeInfo(cfg, { worker: 'w', fetchImpl: aboutFetch('1.13.1', calls) });
  await get(); await get(); await get();
  assert.equal(calls.n, 1);
});

test('a version that cannot be read never blocks judging, and is retried after a minute', async () => {
  let t = 0;
  let up = false;
  const calls = { n: 0 };
  const f = (async () => { calls.n++; if (!up) throw new Error('down'); return new Response(JSON.stringify({ version: '1.13.1' })); }) as unknown as typeof fetch;
  const get = createJudgeInfo(cfg, { worker: 'w', fetchImpl: f, now: () => t });
  assert.deepEqual(await get(), { backend: 'self-hosted', worker: 'w' }, 'judging carries on without a version');
  await get();
  assert.equal(calls.n, 1, 'not hammering a failing endpoint');
  t = 61_000; up = true;
  assert.equal((await get()).judge0, '1.13.1');
});

test('nonsense from /about is ignored', async () => {
  for (const bad of [12, { x: 1 }, 'x'.repeat(100), null]) {
    assert.equal((await createJudgeInfo(cfg, { worker: 'w', fetchImpl: aboutFetch(bad) })()).judge0, undefined);
  }
});

/* ---------- saving: v2 with a safe fallback ---------- */

const completion: Completion = { status: 'judged', verdict: 'accepted', passed: 3, total: 3, maxTimeMs: 5, message: 'ok', results: [{ n: 1, hidden: false, verdict: 'accepted', timeMs: 5 }], testSetHash: 'abc', judgeInfo: { backend: 'x' } };

function recordingRest(behave: (fn: string) => unknown): { rest: Rest; calls: { fn: string; args: Record<string, unknown> }[] } {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  return { calls, rest: { rpc: (async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return behave(fn); }) as Rest['rpc'], select: async () => [] as never } };
}

test('results are saved with the new function, details included', async () => {
  const { rest, calls } = recordingRest(() => true);
  assert.equal(await restQueueStore(rest).complete('id', 'w', completion), true);
  assert.equal(calls[0].fn, 'complete_attempt_v2');
  assert.deepEqual(calls[0].args.p_results, completion.results);
  assert.equal(calls[0].args.p_test_set_hash, 'abc');
  assert.deepEqual(calls[0].args.p_judge_info, { backend: 'x' });
});

test('if the migration is not applied yet, the old function is used and remembered: a verdict is never lost', async () => {
  const { rest, calls } = recordingRest((fn) => { if (fn === 'complete_attempt_v2') throw new RestError(404, 'no such function'); return true; });
  const store = restQueueStore(rest);
  assert.equal(await store.complete('a', 'w', completion), true);
  assert.deepEqual(calls.map((c) => c.fn), ['complete_attempt_v2', 'complete_attempt']);
  assert.equal(calls[1].args.p_results, undefined, 'the old function takes no extras');
  await store.complete('b', 'w', completion);
  assert.deepEqual(calls.slice(2).map((c) => c.fn), ['complete_attempt'], 'the missing function is not asked for again');
});

test('any other error is not swallowed (so the save is retried)', async () => {
  const { rest } = recordingRest(() => { throw new RestError(500, 'boom'); });
  await assert.rejects(restQueueStore(rest).complete('a', 'w', completion), RestError);
});

/* ---------- processJob carries it all through ---------- */

const problem = getProblem('ab-sum') as JudgeProblem;
const hidden = [{ input: '4 5', output: '9' }, { input: '10 20', output: '30' }];
const answers = new Map([...problem.tests, ...hidden].map((t) => [t.input, t.output]));
const okRes = (stdout: string) => ({ status: { id: 3 }, stdout, stderr: '', compile_output: '', time: '0.01', exit_code: 0 });
const job: ClaimedJob = { id: 'j', user_id: 'u', problem_id: 'ab-sum', language: 'python', code: 'x', created_at: '' };

function run(over: Partial<JobDeps> = {}, runBatch = async (jobs: { stdin: string }[]) => jobs.map((j) => okRes(answers.get(j.stdin) ?? 'WRONG'))) {
  const saved: Completion[] = [];
  const store: QueueStore = {
    claim: async () => null, markChecking: async () => true, heartbeat: async () => true, release: async () => true, retry: async () => 'requeued',
    complete: async (_id, _w, r) => { saved.push(r); return true; },
  };
  const deps: JobDeps = { store, hiddenTests: { forProblem: async () => hidden }, runBatch: runBatch as never, getProblem, languageIds: {}, worker: 'w1', heartbeatMs: 1000, log: silentLogger, sleep: async () => {}, ...over };
  return processJob(deps, job).then((outcome) => ({ outcome, saved }));
}

test('a judged result is saved with per-test outcomes, the test-set hash and the judge info', async () => {
  const { outcome, saved } = await run({ judgeInfo: async () => ({ backend: 'rapidapi', worker: 'w1' }) });
  assert.equal(outcome, 'judged');
  const r = saved[0];
  assert.equal(r.results?.length, problem.tests.length + hidden.length);
  assert.ok(r.results!.every((t) => t.verdict === 'accepted'));
  assert.equal(r.testSetHash, testSetHash([...problem.tests, ...hidden]));
  assert.equal(r.judgeInfo?.backend, 'rapidapi');
  assert.equal(r.judgeInfo?.languageId, 92);
  assert.equal(r.judgeInfo?.language, 'python');
  assert.equal(r.judgeInfo?.compare, 'tokens');
  assert.ok((r.judgeInfo?.limits as { memoryKb: number }).memoryKb > 0);
});

test('the saved hash changes when a hidden test changes', async () => {
  const a = (await run()).saved[0].testSetHash;
  const b = (await run({ hiddenTests: { forProblem: async () => [hidden[0], { input: '10 20', output: '31' }] } })).saved[0].testSetHash;
  assert.notEqual(a, b);
});

test('a failure of the judge-info lookup never stops a result from being saved', async () => {
  const { outcome, saved } = await run({ judgeInfo: async () => { throw new Error('lookup failed'); } });
  assert.equal(outcome, 'judged');
  assert.equal(saved[0].verdict, 'accepted');
  assert.equal(saved[0].judgeInfo?.languageId, 92, 'the rest of the info is still there');
});

test('a wrong answer is saved with every test recorded, and no test data', async () => {
  const { saved } = await run({}, async (jobs) => jobs.map(() => okRes('0')));
  const r = saved[0];
  assert.equal(r.verdict, 'wrong_answer');
  assert.ok(r.results!.every((t) => t.verdict === 'wrong_answer'));
  const text = JSON.stringify(r);
  assert.ok(!text.includes('"30"') && !text.includes('10 20'), 'hidden test data must not be in what is saved');
});

test('an unavailable judge saves no result at all (the job is handed back, so there is no verdict, per-test detail or hash)', async () => {
  const { outcome, saved } = await run({}, async () => null as never);
  assert.equal(outcome, 'retried');
  assert.equal(saved.length, 0);
});

/* ---------- rejudge command line ---------- */

const ID = '3f2b8c1e-9d4a-4e6b-8a57-1c2d3e4f5a6b';

test('rejudge arguments: one submission, one problem, verdict filter, and the safe default', () => {
  assert.deepEqual(parseRejudgeArgs(['--attempt', ID]), { kind: 'attempt', id: ID, apply: false });
  assert.deepEqual(parseRejudgeArgs(['--attempt', ID.toUpperCase(), '--yes']), { kind: 'attempt', id: ID, apply: true });
  assert.deepEqual(parseRejudgeArgs(['--problem', 'ab-sum']), { kind: 'problem', problemId: 'ab-sum', verdicts: null, apply: false });
  assert.deepEqual(parseRejudgeArgs(['--problem', 'ab-sum', '--verdicts', 'accepted, wrong_answer', '--yes']), { kind: 'problem', problemId: 'ab-sum', verdicts: ['accepted', 'wrong_answer'], apply: true });
});

test('rejudge arguments: anything unclear is an error, never a guess', () => {
  const bad = (argv: string[]) => assert.equal(parseRejudgeArgs(argv).kind, 'error', argv.join(' '));
  bad([]);
  bad(['--yes']);
  bad(['--attempt', ID, '--problem', 'ab-sum']);
  bad(['--attempt', 'not-a-uuid']);
  bad(['--attempt']);
  bad(['--attempt', ID, '--verdicts', 'accepted']);
  bad(['--problem', 'ab sum']);
  bad(['--problem', "x'; drop table attempts;--"]);
  bad(['--problem', 'ab-sum', '--verdicts', 'accepted,nonsense']);
  bad(['--problem', 'ab-sum', '--verdicts', '']);
  bad(['--problem', 'ab-sum', '--all']);
  bad(['ab-sum']);
  assert.match(REJUDGE_USAGE, /--yes/);
});
