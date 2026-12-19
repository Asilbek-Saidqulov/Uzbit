import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_THRESHOLDS } from '../../server/health.ts';
import { createHealthMonitor } from '../../server/healthMonitor.ts';
import type { Level } from '../../server/log.ts';
import type { QueueStats } from '../../server/queueStats.ts';
import type { WorkerSnapshot } from '../../server/worker.ts';

const T0 = 1_000_000_000_000;
const calm: QueueStats = { queued: 0, running: 0, rejudgeBacklog: 0, oldestQueuedAgeS: 0, judged15m: 3, failed15m: 0, waitP50S: 1, waitP95S: 2, judgeP50S: 2, judgeP95S: 3 };

function rig() {
  const state = { now: T0 + 600_000, lastOk: T0 + 599_000, stats: calm as QueueStats | null };
  const lines: { level: Level; event: string; fields: Record<string, unknown> }[] = [];
  const monitor = createHealthMonitor({
    thresholds: DEFAULT_THRESHOLDS,
    now: () => state.now,
    stats: async () => state.stats,
    log: (level, event, fields = {}) => { lines.push({ level, event, fields }); },
    snapshot: (): WorkerSnapshot => ({
      startedAt: T0, slots: [{ state: 'idle', lastClaimAt: state.now - 500, jobStartedAt: null }],
      lastClaimOkAt: state.lastOk, claimErrors: 0, recent: [], counts: { claimed: 0, judged: 0, failed: 0, retried: 0, lost: 0, unsaved: 0 },
    }),
  });
  return { state, lines, monitor, events: () => lines.map((l) => l.event) };
}

test('while healthy it logs the queue numbers and nothing else', async () => {
  const r = rig();
  assert.equal(await r.monitor(), 'ok');
  await r.monitor();
  assert.deepEqual(r.events(), ['queue_stats', 'queue_stats']);
  assert.equal(r.lines[0].fields.judged15m, 3);
});

test('a change is announced once, at the right level, with the reasons', async () => {
  const r = rig();
  await r.monitor();
  r.state.lastOk = r.state.now - 200_000; // the queue stopped answering
  r.state.stats = null;
  assert.equal(await r.monitor(), 'unhealthy');
  const change = r.lines.find((l) => l.event === 'health_changed')!;
  assert.equal(change.level, 'error');
  assert.deepEqual([change.fields.from, change.fields.to], ['ok', 'unhealthy']);
  assert.match((change.fields.reasons as string[])[0], /not been reachable/);
});

test('a long outage is one line, not one per minute', async () => {
  const r = rig();
  r.state.lastOk = r.state.now - 200_000;
  for (let i = 0; i < 10; i++) { r.state.now += 60_000; r.state.lastOk = r.state.now - 200_000; await r.monitor(); }
  assert.equal(r.events().filter((e) => e === 'health_changed').length, 1);
});

test('recovery is announced too', async () => {
  const r = rig();
  r.state.lastOk = r.state.now - 200_000;
  await r.monitor();
  r.state.lastOk = r.state.now - 500;
  r.state.stats = calm;
  assert.equal(await r.monitor(), 'ok');
  const changes = r.lines.filter((l) => l.event === 'health_changed');
  assert.deepEqual(changes.map((c) => [c.fields.to, c.level]), [['unhealthy', 'error'], ['ok', 'info']]);
});

test('degraded is a warning', async () => {
  const r = rig();
  r.state.stats = { ...calm, oldestQueuedAgeS: 200 };
  assert.equal(await r.monitor(), 'degraded');
  assert.equal(r.lines.find((l) => l.event === 'health_changed')!.level, 'warn');
});

test('a failing stats call is survived', async () => {
  const lines: string[] = [];
  const monitor = createHealthMonitor({
    thresholds: DEFAULT_THRESHOLDS, now: () => T0 + 600_000, log: (_l, e) => { lines.push(e); },
    stats: async () => { throw new Error('boom'); },
    snapshot: () => ({ startedAt: T0, slots: [], lastClaimOkAt: T0 + 599_000, claimErrors: 0, recent: [], counts: { claimed: 0, judged: 0, failed: 0, retried: 0, lost: 0, unsaved: 0 } }),
  });
  assert.equal(await monitor(), 'degraded');
  assert.ok(!lines.includes('queue_stats'));
});
