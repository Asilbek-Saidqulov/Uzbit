import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge0ConfigFromEnv, supabaseFromEnv } from '../../server/config.ts';
import { TestsUnavailableError, createHiddenTestsLoader } from '../../server/hiddenTests.ts';
import { createJudge0Runner } from '../../server/judge0Backend.ts';
import { createRest, RestError, type Rest } from '../../server/supabaseRest.ts';
import { toBase64 } from '../../src/judge/engine/proxyRules.ts';

/* ---------- config ---------- */

test('a self-hosted Judge0 is chosen by JUDGE0_URL and authenticates with X-Auth-Token', () => {
  const c = judge0ConfigFromEnv({ JUDGE0_URL: 'https://judge.example.com/', JUDGE0_AUTH_TOKEN: ' tok ', JUDGE0_RAPIDAPI_KEY: 'ignored', JUDGE0_RAPIDAPI_HOST: 'ignored' });
  assert.deepEqual(c, { kind: 'self-hosted', baseUrl: 'https://judge.example.com', headers: { 'X-Auth-Token': 'tok' }, pollIntervalMs: 400, deadlineMs: 20_000 });
});

test('RapidAPI is used when no JUDGE0_URL is set', () => {
  const c = judge0ConfigFromEnv({ JUDGE0_RAPIDAPI_HOST: 'https://judge0-ce.p.rapidapi.com/', JUDGE0_RAPIDAPI_KEY: 'k', JUDGE0_POLL_MS: '900' });
  assert.equal(c?.kind, 'rapidapi');
  assert.equal(c?.baseUrl, 'https://judge0-ce.p.rapidapi.com');
  assert.deepEqual(c?.headers, { 'X-RapidAPI-Key': 'k', 'X-RapidAPI-Host': 'judge0-ce.p.rapidapi.com' });
  assert.equal(c?.pollIntervalMs, 900);
});

test('no judge configured means null, never a half-working config', () => {
  assert.equal(judge0ConfigFromEnv({}), null);
  assert.equal(judge0ConfigFromEnv({ JUDGE0_RAPIDAPI_HOST: 'h' }), null);
  assert.equal(judge0ConfigFromEnv({ JUDGE0_RAPIDAPI_KEY: 'k' }), null);
});

test('supabase settings fall back to the VITE_ names and require the service key', () => {
  assert.deepEqual(supabaseFromEnv({ VITE_SUPABASE_URL: 'https://x.supabase.co/', VITE_SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's' }), { url: 'https://x.supabase.co', anonKey: 'a', serviceKey: 's' });
  assert.equal(supabaseFromEnv({ SUPABASE_URL: 'https://x.supabase.co' }), null);
});

/* ---------- supabase rest ---------- */

test('rest sends the service key and surfaces HTTP errors', async () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return url.includes('bad') ? new Response('nope', { status: 500 }) : new Response('[1]', { status: 200 });
  }) as unknown as typeof fetch;
  const rest = createRest('https://x.supabase.co/', 'sb_secret_abc', f);
  assert.deepEqual(await rest.rpc('claim_next_submission', { p_worker: 'w' }), [1]);
  assert.equal(seen[0].url, 'https://x.supabase.co/rest/v1/rpc/claim_next_submission');
  assert.equal((seen[0].init.headers as Record<string, string>).apikey, 'sb_secret_abc');
  assert.equal((seen[0].init.headers as Record<string, string>).Authorization, undefined, 'sb_secret_ keys are not Bearer tokens');
  await assert.rejects(rest.select('bad?x=1'), (e: unknown) => e instanceof RestError && e.status === 500);
});

/* ---------- hidden tests loader: fails closed ---------- */

const restReturning = (rows: unknown, calls = { n: 0 }): Rest => ({
  rpc: async () => { throw new Error('unused'); },
  select: async () => { calls.n++; return rows as never; },
});
const good = [{ input: '1 2', output: '3' }, { input: '4 5', output: '9' }];

test('hidden tests are returned and cached for a short while', async () => {
  const calls = { n: 0 };
  let t = 1_000;
  const loader = createHiddenTestsLoader(restReturning([{ tests: good }], calls), { ttlMs: 60_000, now: () => t });
  assert.deepEqual(await loader.forProblem('ab-sum'), good);
  t += 30_000;
  await loader.forProblem('ab-sum');
  assert.equal(calls.n, 1, 'still cached');
  t += 31_000;
  await loader.forProblem('ab-sum');
  assert.equal(calls.n, 2, 'expired, so edits to the tests take effect');
});

test('a problem with no hidden tests is an error, not "no extra tests"', async () => {
  for (const [why, rows] of [['no row', []], ['empty list', [{ tests: [] }]], ['not a list', [{ tests: 'x' }]], ['null', [{ tests: null }]]] as const) {
    await assert.rejects(createHiddenTestsLoader(restReturning(rows)).forProblem('ab-sum'), TestsUnavailableError, why);
  }
});

test('a malformed hidden test makes the whole problem unusable', async () => {
  for (const bad of [{ input: 1, output: '3' }, { input: '1', output: '' }, { input: '1' }, null, 'x']) {
    await assert.rejects(createHiddenTestsLoader(restReturning([{ tests: [...good, bad] }])).forProblem('ab-sum'), TestsUnavailableError);
  }
});

test('failures are never cached', async () => {
  let ok = false;
  const rest: Rest = { rpc: async () => null as never, select: async () => (ok ? [{ tests: good }] : []) as never };
  const loader = createHiddenTestsLoader(rest);
  await assert.rejects(loader.forProblem('p'), TestsUnavailableError);
  ok = true;
  assert.deepEqual(await loader.forProblem('p'), good);
});

test('the problem id is URL-encoded in the query', async () => {
  let path = '';
  const rest: Rest = { rpc: async () => null as never, select: async (p: string) => { path = p; return [{ tests: good }] as never; } };
  await createHiddenTestsLoader(rest).forProblem('a&b=c');
  assert.equal(path, 'hidden_tests?problem_id=eq.a%26b%3Dc&select=tests');
});

/* ---------- judge0 runner ---------- */

const cfg = { kind: 'self-hosted' as const, baseUrl: 'https://j', headers: { 'X-Auth-Token': 't' }, pollIntervalMs: 1, deadlineMs: 50 };
const job = (stdin: string) => ({ source_code: 'print(1)', language_id: 92, stdin, cpu_time_limit: 2 });
const finished = (token: string, stdout: string) => ({ token, status: { id: 3 }, stdout: toBase64(stdout), stderr: '', compile_output: '', time: '0.01', exit_code: 0 });

function judge0Fake(opts: { createStatus?: number; pollsBeforeDone?: number; tokens?: unknown }) {
  const log: { url: string; init?: RequestInit }[] = [];
  let polls = 0;
  const f = (async (url: string, init?: RequestInit) => {
    log.push({ url, init });
    if (init?.method === 'POST') {
      if (opts.createStatus && opts.createStatus !== 200) return new Response('{}', { status: opts.createStatus });
      return new Response(JSON.stringify(opts.tokens ?? [{ token: 'a' }, { token: 'b' }]), { status: 200 });
    }
    polls++;
    const done = polls > (opts.pollsBeforeDone ?? 0);
    return new Response(JSON.stringify({ submissions: [done ? finished('a', '3') : { token: 'a', status: { id: 2 } }, done ? finished('b', '9') : { token: 'b', status: { id: 1 } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, log };
}

test('the runner creates a batch with the judge credentials, waits, and decodes the results in order', async () => {
  const { f, log } = judge0Fake({ pollsBeforeDone: 2 });
  let accepted = 0;
  const run = createJudge0Runner(cfg, { fetchImpl: f, sleep: async () => {} });
  const out = (await run([job('1 2'), job('4 5')], { onAccepted: () => { accepted++; } })) as { stdout: string }[];
  assert.deepEqual(out.map((r) => r.stdout), ['3', '9']);
  assert.equal(accepted, 1);
  assert.equal(log[0].url, 'https://j/submissions/batch?base64_encoded=true');
  assert.equal((log[0].init!.headers as Record<string, string>)['X-Auth-Token'], 't');
  const sent = JSON.parse(log[0].init!.body as string).submissions;
  assert.equal(sent[0].stdin, toBase64('1 2'), 'input is sent as base64');
  assert.equal(log.length, 1 + 3, 'one create and three polls');
});

test('the runner gives up (null) when the judge refuses, answers oddly, or never finishes', async () => {
  const sleep = async () => {};
  assert.equal(await createJudge0Runner(cfg, { fetchImpl: judge0Fake({ createStatus: 500 }).f, sleep })([job('a'), job('b')]), null);
  assert.equal(await createJudge0Runner(cfg, { fetchImpl: judge0Fake({ tokens: [{ token: 'a' }] }).f, sleep })([job('a'), job('b')]), null, 'wrong number of tokens');
  let t = 0;
  const never = createJudge0Runner(cfg, { fetchImpl: judge0Fake({ pollsBeforeDone: 1e9 }).f, sleep: async () => {}, now: () => (t += 20) });
  assert.equal(await never([job('a'), job('b')]), null, 'deadline');
});

test('the runner stops polling as soon as the job is no longer ours', async () => {
  const { f, log } = judge0Fake({ pollsBeforeDone: 1e9 });
  let stop = false;
  const run = createJudge0Runner(cfg, { fetchImpl: f, sleep: async () => { stop = true; }, now: () => 0 });
  assert.equal(await run([job('a'), job('b')], { shouldStop: () => stop }), null);
  assert.equal(log.length, 1, 'no poll was made after stopping');
});
