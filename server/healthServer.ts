import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { DEFAULT_THRESHOLDS, evaluateHealth, type HealthReport, type Thresholds } from './health';
import type { QueueStats } from './queueStats';
import type { WorkerSnapshot } from './worker';

export interface HealthDeps {
  snapshot: () => WorkerSnapshot;
  /** Queue numbers from the database, or null when unknown. */
  stats: () => Promise<QueueStats | null>;
  /** When set, requests that present it get the full report. Everyone else gets only the status. */
  token?: string;
  now?: () => number;
  thresholds?: Partial<Thresholds>;
  /** Queue numbers are fetched at most this often, however many requests arrive. Default 15 s. */
  statsTtlMs?: number;
  /** Do not wait longer than this for the database. Default 3 s. */
  statsTimeoutMs?: number;
}

const sha = (s: string) => createHash('sha256').update(s).digest();
const sameToken = (given: string, expected: string) => timingSafeEqual(sha(given), sha(expected));

/**
 * Serves the worker's health.
 *
 *   GET or HEAD /healthz   (also /)   200 when ok or degraded, 503 when unhealthy. Body: {"status":"ok"|"degraded"|"unhealthy"}.
 *                                     With the token (?token=... or Authorization: Bearer ...) the body also has the
 *                                     reasons, the worker's state and the queue numbers.
 *   GET or HEAD /live                 200 whenever the process is up. For a host's own restart check.
 *
 * Point an uptime monitor at /healthz. A plain HTTP check alerts on "unhealthy"; a keyword check for "status":"ok"
 * also alerts on "degraded".
 */
export function createHealthHandler(deps: HealthDeps): http.RequestListener {
  const now = deps.now ?? Date.now;
  const thresholds = { ...DEFAULT_THRESHOLDS, ...deps.thresholds };
  const ttl = deps.statsTtlMs ?? 15_000;
  const timeout = deps.statsTimeoutMs ?? 3_000;

  let cached: { at: number; value: Promise<QueueStats | null> } | null = null;
  const stats = (): Promise<QueueStats | null> => {
    if (cached && now() - cached.at < ttl) return cached.value;
    const value = Promise.race([
      deps.stats().catch(() => null),
      new Promise<null>((resolve) => { const t = setTimeout(() => resolve(null), timeout); t.unref?.(); }),
    ]);
    cached = { at: now(), value };
    return value;
  };

  const send = (res: http.ServerResponse, code: number, body: string, type = 'application/json') => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  };

  return (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '{"error":"method not allowed"}');
    if (url.pathname === '/live') return send(res, 200, 'ok', 'text/plain');
    if (url.pathname !== '/healthz' && url.pathname !== '/') return send(res, 404, '{"error":"not found"}');

    void (async () => {
      const snap = deps.snapshot();
      const q = await stats();
      const report: HealthReport = evaluateHealth(snap, q, now(), thresholds);
      const code = report.status === 'unhealthy' ? 503 : 200;

      const given = url.searchParams.get('token') ?? /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '';
      const detailed = !!deps.token && given !== '' && sameToken(given, deps.token);
      if (!detailed) return send(res, code, JSON.stringify({ status: report.status }));

      const last = snap.recent.slice(-10);
      send(res, code, JSON.stringify({
        status: report.status,
        reasons: report.reasons,
        uptimeS: Math.round((now() - snap.startedAt) / 1000),
        worker: {
          slots: snap.slots.length,
          busy: snap.slots.filter((s) => s.state === 'processing').length,
          claimErrors: snap.claimErrors,
          lastQueueCheckAgoS: snap.lastClaimOkAt === null ? null : Math.round((now() - snap.lastClaimOkAt) / 1000),
          recent: last,
          counts: snap.counts,
          paused: snap.slots.filter((s) => s.state === 'paused').length,
        },
        judge: snap.judge ?? null,
        queue: q,
      }));
    })().catch(() => send(res, 500, '{"status":"unhealthy"}'));
  };
}

export function startHealthServer(deps: HealthDeps, port: number): http.Server {
  return http.createServer(createHealthHandler(deps)).listen(port, '0.0.0.0');
}
