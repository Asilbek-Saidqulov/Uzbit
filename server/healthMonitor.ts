import { evaluateHealth, type HealthStatus, type Thresholds } from './health';
import type { Logger } from './log';
import type { QueueStats } from './queueStats';
import type { WorkerSnapshot } from './worker';

export interface MonitorDeps {
  snapshot: () => WorkerSnapshot;
  stats: () => Promise<QueueStats | null>;
  thresholds: Thresholds;
  log: Logger;
  now?: () => number;
}

/**
 * One check, meant to run about once a minute. It writes the queue numbers to the log, and says so (at warn or error
 * level) when health changes, and again when it recovers, but stays quiet while nothing changes, so a long outage is
 * one line and not a thousand.
 */
export function createHealthMonitor(deps: MonitorDeps): () => Promise<HealthStatus> {
  const now = deps.now ?? Date.now;
  let last: HealthStatus = 'ok';
  return async () => {
    const stats = await deps.stats().catch(() => null);
    if (stats) deps.log('info', 'queue_stats', { ...stats });
    const report = evaluateHealth(deps.snapshot(), stats, now(), deps.thresholds);
    if (report.status !== last) {
      deps.log(report.status === 'ok' ? 'info' : report.status === 'degraded' ? 'warn' : 'error', 'health_changed', { from: last, to: report.status, reasons: report.reasons });
      last = report.status;
    }
    return report.status;
  };
}
