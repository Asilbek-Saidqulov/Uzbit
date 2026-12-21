// api/submit.ts
//
// Accepts rated submissions and reports their status. It does NOT judge: judging happens in the worker (server/main.ts),
// which takes jobs off the queue. That keeps this function fast, cheap, and independent of how many people are waiting.

import { createProblemCatalog, type ProblemCatalog } from '../src/judge/catalog/problemCatalog';
import { PROBLEMS } from '../src/judge/data/problems';
import { checkSubmitRequest, languageIdFor } from '../src/judge/engine/serverJudge';
import { restCatalogSource } from '../server/catalogSource';
import { languageIdsFromEnv, supabaseFromEnv } from '../server/config';
import { TestsUnavailableError, createHiddenTestsLoader } from '../server/hiddenTests';
import { createRest } from '../server/supabaseRest';
import { serviceHeaders } from './_lib/supabaseHeaders';

export const config = { runtime: 'edge', regions: ['fra1'] };

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const fail = (status: number, error: string, message: string, extra: Record<string, unknown> = {}) =>
  json(status, { ok: false, error, message, ...extra });

interface Env {
  supabaseUrl: string;
  anonKey: string;
  serviceKey: string;
  languageIds: Partial<Record<string, number>>;
}

function readEnv(): Env | null {
  const s = supabaseFromEnv(process.env);
  if (!s || !s.anonKey) return null;
  return { supabaseUrl: s.url, anonKey: s.anonKey, serviceKey: s.serviceKey, languageIds: languageIdsFromEnv(process.env) };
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

async function queuePositionFor(env: Env, queueSeq: number): Promise<number> {
  const url = `${env.supabaseUrl}/rest/v1/attempts?select=id&status=in.(queued,sending,checking)&priority=gte.0&queue_seq=lte.${queueSeq}`; // rejudges (priority -1) run last and do not count
  const res = await fetch(url, { method: 'HEAD', headers: { ...serviceHeaders(env.serviceKey), Prefer: 'count=exact' } });
  const total = /\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1];
  return total ? Math.max(1, Number(total)) : 1;
}

// One catalog per function instance, so its short-lived cache is shared by the requests that instance serves.
let catalog: { key: string; value: ProblemCatalog } | null = null;
function catalogFor(env: Env): ProblemCatalog {
  const key = `${env.supabaseUrl}|${env.serviceKey}`;
  if (!catalog || catalog.key !== key) {
    catalog = {
      key,
      value: createProblemCatalog({
        source: restCatalogSource(createRest(env.supabaseUrl, env.serviceKey)),
        fallback: PROBLEMS,
        log: (level, event, fields) => console[level === 'info' ? 'log' : level](JSON.stringify({ level, event, ...fields })),
      }),
    };
  }
  return catalog.value;
}

const STATUS_FIELDS = 'id,user_id,status,verdict,passed,total,max_time_ms,message,created_at,queue_seq';

export default async function handler(request: Request): Promise<Response> {
  const env = readEnv();
  if (!env) return fail(503, 'not_configured', 'Rated submissions are not set up on this server.');

  // GET /api/submit?id=<uuid> -> status of your own submission (queued | sending | checking | judged | failed)
  if (request.method === 'GET') {
    const userId = await userIdFor(env, request).catch(() => null);
    if (!userId) return fail(401, 'not_signed_in', 'Log in to check submission status.');

    const id = new URL(request.url).searchParams.get('id')?.trim();
    if (!id) return fail(400, 'bad_request', 'Missing submission id.');

    const res = await fetch(`${env.supabaseUrl}/rest/v1/attempts?id=eq.${encodeURIComponent(id)}&select=${STATUS_FIELDS}`, {
      headers: serviceHeaders(env.serviceKey),
    });
    if (!res.ok) return fail(502, 'server_error', 'Could not read submission status.');
    const row = ((await res.json()) as Record<string, unknown>[])[0];
    if (!row) return fail(404, 'not_found', 'Submission not found.');
    if (row.user_id !== userId) return fail(403, 'forbidden', 'That submission belongs to someone else.');

    const waiting = row.status === 'queued' || row.status === 'sending' || row.status === 'checking';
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
        queuePosition: waiting ? await queuePositionFor(env, Number(row.queue_seq)) : 0,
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
  const checked = await checkSubmitRequest(body, (id) => catalogFor(env).get(id));
  if (!checked.ok) return fail(checked.error === 'unsupported_language' ? 422 : 400, checked.error, checked.message);
  const { problem } = checked;
  const { language, code } = checked.value;

  if (!languageIdFor(language, env.languageIds)) return fail(422, 'unsupported_language', 'That language cannot be rated.');

  // Refuse up front if the problem has no hidden tests: judging it would otherwise rest on the examples alone.
  let totalTests: number;
  try {
    const hidden = await createHiddenTestsLoader(createRest(env.supabaseUrl, env.serviceKey)).forProblem(problem.id);
    totalTests = problem.tests.length + hidden.length;
  } catch (e) {
    if (e instanceof TestsUnavailableError) return fail(503, 'tests_unavailable', 'This problem cannot be rated right now.');
    return fail(502, 'server_error', 'Could not prepare your submission. Try again.');
  }

  const createdAt = new Date();
  // The database function atomically checks limits and inserts at the tail of the queue.
  const enqueued = await fetch(`${env.supabaseUrl}/rest/v1/rpc/enqueue_attempt`, {
    method: 'POST',
    headers: { ...serviceHeaders(env.serviceKey), 'Content-Type': 'application/json' },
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
    const detail = (await enqueued.json().catch(() => null)) as { message?: string } | null;
    if (enqueued.status === 400 && detail?.message?.includes('Submission limit')) {
      const minute = detail.message.includes('minute');
      return fail(429, 'rate_limited', detail.message, { retryAfterSeconds: minute ? 15 : 3600 });
    }
    return fail(502, 'server_error', 'Could not enqueue your submission. Try again.');
  }

  const attemptId = ((await enqueued.json().catch(() => [])) as { id: string }[])[0]?.id;
  if (!attemptId) return fail(502, 'server_error', 'Could not confirm your queued submission.');

  const created = await fetch(`${env.supabaseUrl}/rest/v1/attempts?id=eq.${attemptId}&select=${STATUS_FIELDS}`, {
    headers: serviceHeaders(env.serviceKey),
  });
  const current = created.ok ? ((await created.json()) as Record<string, unknown>[])[0] : null;
  const queuePosition = await queuePositionFor(env, Number(current?.queue_seq ?? 0));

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