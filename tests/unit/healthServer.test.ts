import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHealthHandler, type HealthDeps } from '../../server/healthServer.ts';
import type { QueueStats } from '../../server/queueStats.ts';
import type { WorkerSnapshot } from '../../server/worker.ts';

const servers: http.Server[] = [];
after(() => { for (const s of servers) s.close(); });

const calm: QueueStats = { queued: 1, running: 1, rejudgeBacklog: 0, oldestQueuedAgeS: 2, judged15m: 4, failed15m: 0, waitP50S: 1, waitP95S: 2, judgeP50S: 2, judgeP95S: 3 };
const healthy = (now: number): WorkerSnapshot => ({
  startedAt: now - 600_000,
  slots: [{ state: 'idle', lastClaimAt: now - 500, jobStartedAt: null }, { state: 'processing', lastClaimAt: now - 5000, jobStartedAt: now - 2000 }],
  lastClaimOkAt: now - 500, claimErrors: 0, recent: ['judged', 'judged'], counts: { claimed: 2, judged: 2, failed: 0, retried: 0, lost: 0, unsaved: 0 },
});
const broken = (now: number): WorkerSnapshot => ({ ...healthy(now), lastClaimOkAt: now - 300_000, claimErrors: 90 });

async function serve(deps: Partial<HealthDeps> & { snap?: (n: number) => WorkerSnapshot }) {
  const full: HealthDeps = {
    snapshot: () => (deps.snap ?? healthy)(Date.now()),
    stats: async () => calm,
    ...deps,
  };
  const server = http.createServer(createHealthHandler(full));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, get: (path: string, init?: RequestInit) => fetch(base + path, init) };
}

test('a healthy worker answers 200 with only its status', async () => {
  const { get } = await serve({});
  const res = await get('/healthz');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '{"status":"ok"}');
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('/ behaves like /healthz, so an existing monitor on the root URL starts to mean something', async () => {
  const ok = await serve({});
  assert.equal((await ok.get('/')).status, 200);
  const bad = await serve({ snap: broken });
  assert.equal((await bad.get('/')).status, 503);
});

test('an unhealthy worker answers 503', async () => {
  const { get } = await serve({ snap: broken });
  const res = await get('/healthz');
  assert.equal(res.status, 503);
  assert.equal(await res.text(), '{"status":"unhealthy"}');
});

test('a degraded worker still answers 200 (so a plain check does not page for it), but says so', async () => {
  const { get } = await serve({ stats: async () => ({ ...calm, oldestQueuedAgeS: 200 }) });
  const res = await get('/healthz');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '{"status":"degraded"}', 'a keyword monitor for "status":"ok" will catch this');
});

test('HEAD works, because many uptime monitors use it', async () => {
  const ok = await serve({});
  const res = await ok.get('/healthz', { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '');
  const bad = await serve({ snap: broken });
  assert.equal((await bad.get('/healthz', { method: 'HEAD' })).status, 503);
});

test('/live answers 200 even when everything else is broken (for a host restart check)', async () => {
  const { get } = await serve({ snap: broken, stats: async () => null });
  assert.equal((await get('/live')).status, 200);
});

test('unknown paths and methods are refused', async () => {
  const { get } = await serve({});
  assert.equal((await get('/admin')).status, 404);
  assert.equal((await get('/healthz', { method: 'POST' })).status, 405);
  assert.equal((await get('/healthz/extra')).status, 404);
});

/* ---------- details only with the token ---------- */

test('with the right token the report includes reasons, worker state and queue numbers', async () => {
  const { get } = await serve({ token: 'tok-123', snap: broken });
  const res = await get('/healthz?token=tok-123');
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.status, 'unhealthy');
  assert.match(body.reasons[0], /not been reachable/);
  assert.equal(body.worker.slots, 2);
  assert.equal(body.worker.claimErrors, 90);
  assert.deepEqual(body.queue, calm);
  assert.ok(body.uptimeS >= 599);
});

test('the Authorization header works as well as the query', async () => {
  const { get } = await serve({ token: 'tok-123' });
  const body = await (await get('/healthz', { headers: { Authorization: 'Bearer tok-123' } })).json();
  assert.ok(body.worker && body.queue);
});

test('without the token, or with a wrong one, nothing but the status is revealed', async () => {
  const { get } = await serve({ token: 'tok-123', snap: broken });
  for (const path of ['/healthz', '/healthz?token=', '/healthz?token=wrong', '/healthz?token=tok-12', '/healthz?token=tok-1234', '/healthz?token=TOK-123']) {
    const text = await (await get(path)).text();
    assert.equal(text, '{"status":"unhealthy"}', path);
  }
  const wrongHeader = await (await get('/healthz', { headers: { Authorization: 'Bearer nope' } })).text();
  assert.equal(wrongHeader, '{"status":"unhealthy"}');
});

test('if no token is configured, nobody gets details, not even by sending an empty one', async () => {
  const { get } = await serve({ snap: broken });
  for (const path of ['/healthz', '/healthz?token=', '/healthz?token=anything']) assert.equal(await (await get(path)).text(), '{"status":"unhealthy"}');
});

test('the token is never echoed back', async () => {
  const { get } = await serve({ token: 'tok-SECRET-123' });
  assert.ok(!(await (await get('/healthz?token=tok-SECRET-123')).text()).includes('SECRET'));
});

/* ---------- the database is not hammered, and cannot hang a check ---------- */

test('queue numbers are fetched at most once per interval, however many pings arrive', async () => {
  let calls = 0;
  const { get } = await serve({ statsTtlMs: 60_000, stats: async () => { calls++; return calm; } });
  await Promise.all(Array.from({ length: 25 }, () => get('/healthz')));
  await get('/healthz');
  assert.equal(calls, 1);
});

test('queue numbers are fetched again once the interval has passed', async () => {
  let calls = 0;
  let t = 1_000_000;
  const { get } = await serve({ now: () => t, snap: (n) => healthy(t), statsTtlMs: 10_000, stats: async () => { calls++; return calm; } });
  await get('/healthz');
  t += 5_000; await get('/healthz');
  assert.equal(calls, 1);
  t += 6_000; await get('/healthz');
  assert.equal(calls, 2);
});

test('a database that hangs cannot hang the health check', async () => {
  const { get } = await serve({ statsTimeoutMs: 80, stats: () => new Promise(() => {}) });
  const t = Date.now();
  const res = await get('/healthz');
  assert.ok(Date.now() - t < 1500, 'it answered without waiting for the database');
  assert.equal(await res.text(), '{"status":"degraded"}', 'unknown queue numbers are degraded, not fine');
});

test('a database that throws is handled the same way', async () => {
  const { get } = await serve({ stats: async () => { throw new Error('down'); } });
  const res = await get('/healthz');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '{"status":"degraded"}');
});

/* ---------- the judge's side ---------- */

const judgeDown = (now: number): WorkerSnapshot => ({
  ...healthy(now),
  slots: [{ state: 'paused', lastClaimAt: now - 40_000, jobStartedAt: null }, { state: 'paused', lastClaimAt: now - 40_000, jobStartedAt: null }],
  judge: { breaker: { state: 'open', openSince: now - 20_000, failures: 0, lastReason: 'the judge answered HTTP 503', opened: 1, probes: 3 }, budget: { capacity: 64, inUse: 0, waiting: 0 } },
});

test('with the token the report shows the breaker, the run budget and how many slots are paused', async () => {
  const { get } = await serve({ token: 'tok-123', snap: judgeDown });
  const res = await get('/healthz?token=tok-123');
  assert.equal(res.status, 200, 'degraded is still HTTP 200');
  const body = await res.json();
  assert.equal(body.status, 'degraded');
  assert.equal(body.judge.breaker.state, 'open');
  assert.equal(body.judge.budget.capacity, 64);
  assert.equal(body.worker.paused, 2);
});

test('without the token the breaker reason is not revealed', async () => {
  const { get } = await serve({ token: 'tok-123', snap: judgeDown });
  const text = await (await get('/healthz')).text();
  assert.equal(text, '{"status":"degraded"}');
});
