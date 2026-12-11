/**
 * Server-side proxy to Judge0 on RapidAPI. The browser posts here; this function adds the
 * RapidAPI key, so the key never reaches the browser.
 *
 * Server environment variables (set in Vercel, not in .env files):
 *   JUDGE0_RAPIDAPI_KEY   your RapidAPI key
 *   JUDGE0_RAPIDAPI_HOST  the host shown on the Judge0 CE page, e.g. judge0-ce.p.rapidapi.com
 */
import { checkProxyRequest, decodeJudge0Result, MAX_BODY_CHARS, toBase64 } from '../src/judge/engine/proxyRules';

/** Frankfurt: closer to the Judge0 servers and to Uzbekistan than the default. Remove `regions` to run near each visitor. */
export const config = { runtime: 'edge', regions: ['fra1'] };

/** How long to keep polling for a finished result before giving up. */
const POLL_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 250;
/** Judge0 status ids 1 (In Queue) and 2 (Processing) mean the run is not finished yet. */
const UNFINISHED = (id: number | undefined) => id === undefined || id <= 2;

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/** An error answer from Judge0 or RapidAPI, with the start of its own message so the cause is visible. */
async function failure(res: Response): Promise<Response> {
  let detail = '';
  try {
    detail = (await res.text()).slice(0, 300);
  } catch {
    /* no body */
  }
  console.error('judge0 upstream error', res.status, detail);
  return json(res.status, { error: `Judge service returned HTTP ${res.status}.`, detail });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });

  // Require a signed-in user (same check as /api/submit).
  const supabaseUrl = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anonKey = (process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  const header = req.headers.get('authorization') ?? '';
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1];
  if (!token || !supabaseUrl || !anonKey) return json(401, { error: 'Log in to use the judge.' });
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return json(401, { error: 'Log in to use the judge.' });

  const key = process.env.JUDGE0_RAPIDAPI_KEY?.trim();
  const host = process.env.JUDGE0_RAPIDAPI_HOST?.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!key || !host) return json(500, { error: 'The judge service is not configured on the server.' });

  const text = await req.text();
  if (text.length > MAX_BODY_CHARS) return json(413, { error: 'Request too large.' });

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return json(400, { error: 'Body must be JSON.' });
  }
  const checked = checkProxyRequest(parsed);
  if (!checked.ok) return json(400, { error: checked.error });

  const base = `https://${host}`;
  const auth = { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': host };

  try {
    // 1. Create the submission. RapidAPI may answer before the program has finished.
    const created = await fetch(`${base}/submissions?base64_encoded=true&wait=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      // base64_encoded=true: source and input are sent as base64, and the result comes back as base64.
      body: JSON.stringify({
        ...checked.value,
        source_code: toBase64(checked.value.source_code),
        stdin: toBase64(checked.value.stdin),
      }),
    });
    if (!created.ok) return failure(created);

    let result: any = await created.json();

    // 2. If it is still queued or running, poll the token until it finishes or we run out of time.
    const deadline = Date.now() + POLL_TIMEOUT_MS;
    while (result?.token && UNFINISHED(result?.status?.id) && Date.now() < deadline) {
      await sleep(POLL_INTERVAL_MS);
      const polled = await fetch(`${base}/submissions/${result.token}?base64_encoded=true&fields=*`, {
        headers: auth,
      });
      if (!polled.ok) return failure(polled);
      result = await polled.json();
    }

    return json(200, decodeJudge0Result(result));
  } catch (err) {
    console.error('judge0 proxy failed:', err);
    return json(502, { error: 'The judge service could not be reached.' });
  }
}