/**
 * Rated submissions. The browser posts a solution here; this function checks who is asking, runs the code on Judge0
 * against every test (the hidden ones too), saves the result, and sends back the verdict.
 *
 * It is the only way to get an attempt into the database as "verified", and verified attempts are the only ones that
 * count toward rating. The browser has no permission to write attempts at all (see migration 0004).
 *
 * Server environment variables (set in Vercel, never in a .env file the browser can read):
 *   SUPABASE_URL                project URL (VITE_SUPABASE_URL is used if this is not set)
 *   SUPABASE_ANON_KEY           public anon key (VITE_SUPABASE_ANON_KEY is used if this is not set)
 *   SUPABASE_SERVICE_ROLE_KEY   SECRET. Lets this function write attempts. Never give it a VITE_ prefix.
 *                               Either the new "sb_secret_..." key or the older service_role key works.
 *   JUDGE0_RAPIDAPI_KEY         your RapidAPI key (the same one api/judge0.ts uses)
 *   JUDGE0_RAPIDAPI_HOST        e.g. judge0-ce.p.rapidapi.com
 *   JUDGE0_LANG_PYTHON, JUDGE0_LANG_JAVASCRIPT, JUDGE0_LANG_CPP, JUDGE0_LANG_RUST   optional language ids
 */
import { getProblem } from '../src/judge/data/problems';
import { decodeJudge0Result, toBase64 } from '../src/judge/engine/proxyRules';
import { checkSubmitRequest, judgeOnServer, languageIdFor, RATE_LIMITS, type Judge0Job } from '../src/judge/engine/serverJudge';
import { HIDDEN_TESTS } from './_data/hiddenTests';
import { serviceHeaders } from './_lib/supabaseHeaders';

export const config = { runtime: 'edge', regions: ['fra1'] };

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const POLL_INTERVAL_MS = 400;
/** Vercel's edge runtime must start answering within 25 seconds, so give up a little before that. */
const POLL_DEADLINE_MS = 20_000;
const UNFINISHED = (id: unknown) => typeof id !== 'number' || id <= 2;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const fail = (status: number, error: string, message: string, extra: Record<string, unknown> = {}) => json(status, { ok: false, error, message, ...extra });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Env {
  supabaseUrl: string;
  anonKey: string;
  serviceKey: string;
  judgeKey: string;
  judgeHost: string;
  languageIds: Partial<Record<string, number>>;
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
    languageIds: { python: id(e.JUDGE0_LANG_PYTHON), javascript: id(e.JUDGE0_LANG_JAVASCRIPT), cpp: id(e.JUDGE0_LANG_CPP), rust: id(e.JUDGE0_LANG_RUST) },
  };
}

/** Who is asking? Supabase answers for the access token the browser sent. Null if it is missing or no longer valid. */
async function userIdFor(env: Env, request: Request): Promise<string | null> {
  const header = request.headers.get('authorization') ?? '';
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1];
  if (!token) return null;
  const res = await fetch(`${env.supabaseUrl}/auth/v1/user`, { headers: { apikey: env.anonKey, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: unknown };
  return typeof user.id === 'string' ? user.id : null;
}

/** How many rated submissions this person made since `sinceMs` ago. Null if the count could not be read. */
async function recentCount(env: Env, userId: string, sinceMs: number): Promise<number | null> {
  const since = new Date(Date.now() - sinceMs).toISOString();
  const url = `${env.supabaseUrl}/rest/v1/attempts?select=id&user_id=eq.${userId}&verified=eq.true&created_at=gte.${encodeURIComponent(since)}`;
  // HEAD with count=exact returns only the total, in the Content-Range header ("*/12").
  const res = await fetch(url, { method: 'HEAD', headers: { ...serviceHeaders(env.serviceKey), Prefer: 'count=exact' } });
  if (!res.ok) return null;
  const total = /\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1];
  return total === undefined ? null : Number(total);
}

/** Runs all the programs in one Judge0 batch and waits for them to finish. Null if it fails or takes too long. */
async function runBatch(env: Env, jobs: Judge0Job[]): Promise<unknown[] | null> {
  const base = `https://${env.judgeHost}`;
  const auth = { 'X-RapidAPI-Key': env.judgeKey, 'X-RapidAPI-Host': env.judgeHost };
  const created = await fetch(`${base}/submissions/batch?base64_encoded=true`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify({ submissions: jobs.map((j) => ({ ...j, source_code: toBase64(j.source_code), stdin: toBase64(j.stdin) })) }),
  });
  if (!created.ok) {
    console.error('judge0 batch create failed', created.status, (await created.text()).slice(0, 300));
    return null;
  }
  const tokens = ((await created.json()) as { token?: string }[]).map((t) => t?.token);
  if (tokens.length !== jobs.length || tokens.some((t) => typeof t !== 'string')) return null;

  const fields = 'token,status,stdout,stderr,compile_output,time,message,exit_code';
  const deadline = Date.now() + POLL_DEADLINE_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const polled = await fetch(`${base}/submissions/batch?tokens=${tokens.join(',')}&base64_encoded=true&fields=${fields}`, { headers: auth });
    if (!polled.ok) {
      console.error('judge0 batch poll failed', polled.status);
      return null;
    }
    const rows = ((await polled.json()) as { submissions?: { token?: string; status?: { id?: number } }[] }).submissions ?? [];
    const byToken = new Map(rows.map((r) => [r.token, r]));
    const ordered = tokens.map((t) => byToken.get(t));
    if (ordered.every((r) => r && !UNFINISHED(r.status?.id))) return ordered.map((r) => decodeJudge0Result(r));
  }
  return null;
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'POST') return fail(405, 'bad_request', 'Use POST.');

  const env = readEnv();
  if (!env) return fail(503, 'not_configured', 'Rated submissions are not set up on this server.');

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

  for (const limit of RATE_LIMITS) {
    const used = await recentCount(env, userId, limit.windowMs).catch(() => null);
    if (used === null) return fail(502, 'server_error', 'Could not check your recent submissions. Try again in a moment.');
    if (used >= limit.max) {
      return fail(429, 'rate_limited', `You can submit ${limit.max} times ${limit.label}. Try again soon.`, { retryAfterSeconds: limit.retryAfterSeconds });
    }
  }

  // The examples the browser also shows, then the hidden tests that only this server holds.
  const tests = [...problem.tests, ...(HIDDEN_TESTS[problem.id] ?? [])];
  const result = await judgeOnServer({ problem, tests, code, language, languageId, runBatch: (jobs) => runBatch(env, jobs) });

  // A judge that failed says nothing about the learner's code, so nothing is recorded.
  if (result.verdict === 'unavailable') return fail(503, 'unavailable', result.message);

  const attempt = { id: crypto.randomUUID(), at: Date.now() };
  const saved = await fetch(`${env.supabaseUrl}/rest/v1/attempts`, {
    method: 'POST',
    headers: { ...serviceHeaders(env.serviceKey), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({
      id: attempt.id,
      user_id: userId,
      problem_id: problem.id,
      language,
      code,
      verdict: result.verdict,
      passed: result.passed,
      total: result.total,
      verified: true,
      created_at: new Date(attempt.at).toISOString(),
    }),
  });
  if (!saved.ok) {
    console.error('could not save attempt', saved.status, (await saved.text()).slice(0, 300));
    return fail(502, 'server_error', 'Your code was judged but the result could not be saved. Try again.');
  }

  return json(200, { ok: true, attempt: { id: attempt.id, at: attempt.at }, ...result });
}
