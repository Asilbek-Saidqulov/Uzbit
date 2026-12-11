// api/submit.ts

import { getProblem } from '../src/judge/data/problems';
import { decodeJudge0Result, toBase64 } from '../src/judge/engine/proxyRules';
import { checkSubmitRequest, judgeOnServer, languageIdFor, type Judge0Job } from '../src/judge/engine/serverJudge';
import { serviceHeaders } from './_lib/supabaseHeaders';

export const config = { runtime: 'edge', regions: ['fra1'] };

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const POLL_INTERVAL_MS = 400;
const POLL_DEADLINE_MS = 20_000;
const UNFINISHED = (id: unknown) => typeof id !== 'number' || id <= 2;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const fail = (status: number, error: string, message: string, extra: Record<string, unknown> = {}) =>
  json(status, { ok: false, error, message, ...extra });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Env {
  supabaseUrl: string;
  anonKey: string;
  serviceKey: string;
  judgeKey: string;
  judgeHost: string;
  languageIds: Partial<Record<string, number>>;
}

interface HiddenTest {
  input: string;
  output: string;
}

let cachedHidden: Record<string, readonly HiddenTest[]> | null = null;
let cacheTime = 0;
const HIDDEN_CACHE_MS = 5 * 60 * 1000;

async function loadHiddenTests(env: Env): Promise<Record<string, readonly HiddenTest[]>> {
  const now = Date.now();
  if (cachedHidden && now - cacheTime < HIDDEN_CACHE_MS) return cachedHidden;

  const res = await fetch(`${env.supabaseUrl}/rest/v1/hidden_tests?select=problem_id,tests`, {
    headers: serviceHeaders(env.serviceKey),
  });
  if (!res.ok) throw new Error('Could not load hidden tests');

  const rows = (await res.json()) as { problem_id: string; tests: HiddenTest[] }[];
  const map: Record<string, HiddenTest[]> = {};
  for (const row of rows) {
    if (Array.isArray(row.tests)) map[row.problem_id] = row.tests;
  }
  cachedHidden = map;
  cacheTime = now;
  return map;
}

function readEnv(): Env | null {
  const e = process.env;
  const supabaseUrl = (e.SUPABASE_URL ?? e.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anonKey = (e.SUPABASE_ANON_KEY ?? e.VITE_SUPABASE_ANON_KEY ?? '').trim();
  const serviceKey = (e.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  const judgeKey = (e.JUDGE0_RAPIDAPI_KEY ?? '').trim();
  const judgeHost = (e.JUDGE0_RAPIDAPI_HOST ?? '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!supabaseUrl || !anonKey || !serviceKey || !judgeKey || !judgeHost) return null;
  const id = (v: string | undefined) => (v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : undefined);
  return {
    supabaseUrl,
    anonKey,
    serviceKey,
    judgeKey,
    judgeHost,
    languageIds: {
      python: id(e.JUDGE0_LANG_PYTHON),
      javascript: id(e.JUDGE0_LANG_JAVASCRIPT),
      cpp: id(e.JUDGE0_LANG_CPP),
      rust: id(e.JUDGE0_LANG_RUST),
    },
  };
}

async function userIdFor(env: Env, request: Request): Promise<string | null> {
  const header = request.headers.get('authorization') ?? '';
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1];
  if (!token) return null;
  const res = await fetch(`${env.supabaseUrl}/auth/v1/user`, {
    headers: { apikey: env.anonKey, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: unknown };
  return typeof user.id === 'string' ? user.id : null;
}

async function updateAttempt(env: Env, id: string, patch: Record<string, unknown>): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${env.supabaseUrl}/rest/v1/attempts?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { ...serviceHeaders(env.serviceKey), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(patch),
    });
    if (res.ok) return true;
    await sleep(100 * (attempt + 1));
  }
  return false;
}

async function queuePositionFor(env: Env, queueSeq: number): Promise<number> {
  const url = `${env.supabaseUrl}/rest/v1/attempts?select=id&status=in.(queued,sending,checking)&queue_seq=lte.${queueSeq}`;
  const res = await fetch(url, { method: 'HEAD', headers: { ...serviceHeaders(env.serviceKey), Prefer: 'count=exact' } });
  const total = /\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1];
  return total ? Math.max(1, Number(total)) : 1;
}

async function runBatch(env: Env, attemptId: string, jobs: Judge0Job[]): Promise<unknown[] | null> {
  const base = `https://${env.judgeHost}`;
  const auth = { 'X-RapidAPI-Key': env.judgeKey, 'X-RapidAPI-Host': env.judgeHost };
  const created = await fetch(`${base}/submissions/batch?base64_encoded=true`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify({
      submissions: jobs.map((j) => ({ ...j, source_code: toBase64(j.source_code), stdin: toBase64(j.stdin) })),
    }),
  });
  if (!created.ok) return null;
  const tokens = ((await created.json()) as { token?: string }[]).map((t) => t?.token);
  if (tokens.length !== jobs.length || tokens.some((t) => typeof t !== 'string')) return null;

  // Transition from "sending" -> "checking" as soon as Judge0 accepts the batch.
  await updateAttempt(env, attemptId, { status: 'checking' });

  const fields = 'token,status,stdout,stderr,compile_output,time,message,exit_code';
  const deadline = Date.now() + POLL_DEADLINE_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const polled = await fetch(`${base}/submissions/batch?tokens=${tokens.join(',')}&base64_encoded=true&fields=${fields}`, {
      headers: auth,
    });
    if (!polled.ok) return null;
    const rows = ((await polled.json()) as { submissions?: { token?: string; status?: { id?: number } }[] }).submissions ?? [];
    const byToken = new Map(rows.map((r) => [r.token, r]));
    const ordered = tokens.map((t) => byToken.get(t));
    if (ordered.every((r) => r && !UNFINISHED(r.status?.id))) return ordered.map((r) => decodeJudge0Result(r));
  }
  return null;
}

/** Claims and judges queued submissions strictly one by one in FIFO order. */
async function drainQueue(env: Env, maxJobs = 10): Promise<void> {
  for (let i = 0; i < maxJobs; i++) {
    const claimedRes = await fetch(`${env.supabaseUrl}/rest/v1/rpc/claim_next_submission`, {
      method: 'POST',
      headers: { ...serviceHeaders(env.serviceKey), 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!claimedRes.ok) return;
    const rows = (await claimedRes.json()) as {
      id: string;
      problem_id: string;
      language: 'python' | 'javascript' | 'cpp' | 'rust';
      code: string;
    }[];
    const job = rows[0];
    if (!job) return;

    const problem = getProblem(job.problem_id);
    const languageId = languageIdFor(job.language, env.languageIds);
    if (!problem || !languageId) {
      await updateAttempt(env, job.id, {
        status: 'failed',
        verdict: 'unavailable',
        message: 'Unsupported problem or language.',
        lease_until: null,
      });
      continue;
    }

    const hidden = await loadHiddenTests(env);
    const tests = [...problem.tests, ...(hidden[problem.id] ?? [])];
    // Heartbeat so a long Judge0 batch does not expire the lease.
    await fetch(`${env.supabaseUrl}/rest/v1/rpc/heartbeat_lease`, {
      method: 'POST',
      headers: { ...serviceHeaders(env.serviceKey), 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_id: job.id }),
    }).catch(() => {});

    const result = await judgeOnServer({
      problem,
      tests,
      code: job.code,
      language: job.language,
      languageId,
      runBatch: (jobs) => runBatch(env, job.id, jobs),
    });

    if (result.verdict === 'unavailable') {
      await updateAttempt(env, job.id, {
        status: 'failed',
        verdict: 'unavailable',
        message: result.message,
        lease_until: null,
      });
      continue;
    }

    await updateAttempt(env, job.id, {
      status: 'judged',
      verdict: result.verdict,
      passed: result.passed,
      total: result.total,
      max_time_ms: result.maxTimeMs,
      message: result.message,
      lease_until: null,
      verified: true,
    });
  }
}

export default async function handler(request: Request): Promise<Response> {
  const env = readEnv();
  if (!env) return fail(503, 'not_configured', 'Rated submissions are not set up on this server.');

  // GET /api/submit?id=<uuid> -> poll live status (queued | sending | checking | judged | failed)
  if (request.method === 'GET') {
    const userId = await userIdFor(env, request).catch(() => null);
    if (!userId) return fail(401, 'not_signed_in', 'Log in to check submission status.');

    const id = new URL(request.url).searchParams.get('id')?.trim();
    if (!id) return fail(400, 'bad_request', 'Missing submission id.');
    // Nudge the queue in case a previous worker timed out before draining the next item.
    await drainQueue(env, 1).catch(() => { });

    const res = await fetch(
      `${env.supabaseUrl}/rest/v1/attempts?id=eq.${encodeURIComponent(id)}&select=id,user_id,status,verdict,passed,total,max_time_ms,message,created_at,queue_seq`,
      { headers: serviceHeaders(env.serviceKey) }
    );
    if (!res.ok) return fail(502, 'server_error', 'Could not read submission status.');
    const rows = (await res.json()) as Record<string, unknown>[];
    const row = rows[0];
    if (!row) return fail(404, 'not_found', 'Submission not found.');
    if (row.user_id !== userId) return fail(403, 'forbidden', 'That submission belongs to someone else.');

    const queuePosition =
      row.status === 'queued' || row.status === 'sending' || row.status === 'checking'
        ? await queuePositionFor(env, Number(row.queue_seq))
        : 0;

    return json(200, {
      ok: true,
      submission: {
        id: row.id,
        status: row.status,
        verdict: row.verdict,
        passed: row.passed,
        total: row.total,
        maxTimeMs: row.max_time_ms,
        message: row.message,
        at: Date.parse(String(row.created_at)),
        queuePosition,
      },
    });
  }

  if (request.method !== 'POST') return fail(405, 'bad_request', 'Use GET or POST.');

  const userId = await userIdFor(env, request).catch(() => null);
  if (!userId) return fail(401, 'not_signed_in', 'Log in to submit for rating.');

  const text = await request.text();
  if (text.length > 120_000) return fail(413, 'bad_request', 'Request too large.');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail(400, 'bad_request', 'Body must be JSON.');
  }
  const checked = checkSubmitRequest(body, getProblem);
  if (!checked.ok) return fail(checked.error === 'unsupported_language' ? 422 : 400, checked.error, checked.message);
  const { problem } = checked;
  const { language, code } = checked.value;

  const languageId = languageIdFor(language, env.languageIds);
  if (!languageId) return fail(422, 'unsupported_language', 'That language cannot be rated.');

  const createdAt = new Date();
  const hidden = await loadHiddenTests(env);
  const totalTests = problem.tests.length + (hidden[problem.id]?.length ?? 0);

  // The database function atomically checks limits and inserts at the tail of the sequence.
  const enqueued = await fetch(`${env.supabaseUrl}/rest/v1/rpc/enqueue_attempt`, {
    method: 'POST',
    headers: { ...serviceHeaders(env.serviceKey), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({
      p_user_id: userId,
      p_problem_id: problem.id,
      p_language: language,
      p_code: code,
      p_verdict: 'unavailable',
      p_passed: 0,
      p_total: totalTests,
    }),
  });
  if (!enqueued.ok) {
    const detail = await enqueued.json().catch(() => null) as { message?: string } | null;
    if (enqueued.status === 400 && detail?.message?.includes('Submission limit')) {
      const minute = detail.message.includes('minute');
      return fail(429, 'rate_limited', detail.message, {
        retryAfterSeconds: minute ? 15 : 3600,
      });
    }
    return fail(502, 'server_error', 'Could not enqueue your submission. Try again.');
  }

  const enqueueRows = await enqueued.json().catch(() => []) as { id: string }[];
  const attemptId = enqueueRows[0]?.id;
  if (!attemptId) {
    return fail(502, 'server_error', 'Could not confirm your queued submission.');
  }

  // Claim at most one job. Polling and later submissions nudge the queue forward.
  await drainQueue(env, 1);

  const checkRes = await fetch(
    `${env.supabaseUrl}/rest/v1/attempts?id=eq.${attemptId}&select=id,status,verdict,passed,total,max_time_ms,message,created_at,queue_seq`,
    { headers: serviceHeaders(env.serviceKey) }
  );
  const current = checkRes.ok ? ((await checkRes.json()) as Record<string, unknown>[])[0] : null;
  const queuePosition =
    !current || current.status === 'queued' || current.status === 'sending' || current.status === 'checking'
      ? await queuePositionFor(env, Number(current?.queue_seq ?? 0))
      : 0;

  return json(202, {
    ok: true,
    submission: {
      id: attemptId,
      status: (current?.status as string) ?? 'queued',
      verdict: (current?.verdict as string) ?? 'unavailable',
      passed: Number(current?.passed ?? 0),
      total: Number(current?.total ?? totalTests),
      maxTimeMs: Number(current?.max_time_ms ?? 0),
      message: String(current?.message ?? ''),
      at: createdAt.getTime(),
      queuePosition,
    },
  });
}