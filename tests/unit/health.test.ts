import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_THRESHOLDS, evaluateHealth } from '../../server/health.ts';
import { parseQueueStats, type QueueStats } from '../../server/queueStats.ts';
import type { WorkerSnapshot } from '../../server/worker.ts';

const T0 = 1_000_000_000_000;
const at = (s: number) => T0 + s * 1000;

/** A worker that started at T0, with two idle slots that have been polling and a queue that answers. */
function snap(over: Partial<WorkerSnapshot> & { nowS?: number } = {}): WorkerSnapshot {
  const nowS = over.nowS ?? 600;
  const base: WorkerSnapshot = {
    startedAt: T0,
    slots: [{ state: 'idle', lastClaimAt: at(nowS - 1), jobStartedAt: null }, { state: 'idle', lastClaimAt: at(nowS - 1), jobStartedAt: null }],
    lastClaimOkAt: at(nowS - 1),
    claimErrors: 0,
    recent: ['judged', 'judged', 'failed', 'judged'],
    counts: { claimed: 4, judged: 3, failed: 1, lost: 0, unsaved: 0 },
  };
  const { nowS: _n, ...rest } = over;
  return { ...base, ...rest };
}
const stats = (over: Partial<QueueStats> = {}): QueueStats => ({ queued: 0, running: 0, rejudgeBacklog: 0, oldestQueuedAgeS: 0, judged15m: 5, failed15m: 0, waitP50S: 1, waitP95S: 3, judgeP50S: 2, judgeP95S: 5, ...over });
const check = (s: WorkerSnapshot, q: QueueStats | null, nowS = 600) => evaluateHealth(s, q, at(nowS));

test('a working worker with a calm queue is ok', () => {
  assert.deepEqual(check(snap(), stats()), { status: 'ok', reasons: [] });
});

test('a worker that just started is never judged by the first seconds', () => {
  const young = snap({ nowS: 10, lastClaimOkAt: null, slots: [{ state: 'idle', lastClaimAt: at(0), jobStartedAt: null }] });
  assert.equal(check(young, null, 10).status, 'ok');
});

test('the database being unreachable is unhealthy, and says for how long', () => {
  const r = check(snap({ lastClaimOkAt: at(500), claimErrors: 40 }), null);
  assert.equal(r.status, 'unhealthy');
  assert.match(r.reasons[0], /not been reachable for 100s/);
  assert.match(r.reasons[0], /40 failed/);
});

test('never having reached the queue since starting is unhealthy once the grace period has passed', () => {
  const r = check(snap({ lastClaimOkAt: null, claimErrors: 12 }), null);
  assert.equal(r.status, 'unhealthy');
  assert.match(r.reasons[0], /never been reachable/);
});

test('a few failed checks are only a warning while the last success is recent', () => {
  const r = check(snap({ claimErrors: 3, lastClaimOkAt: at(590) }), stats());
  assert.equal(r.status, 'degraded');
  assert.match(r.reasons[0], /last 3 queue checks failed/);
});

test('a slot whose loop has died is unhealthy; one that is merely busy is not', () => {
  const dead = snap({ slots: [{ state: 'idle', lastClaimAt: at(400), jobStartedAt: null }, { state: 'idle', lastClaimAt: at(599), jobStartedAt: null }] });
  const r = check(dead, stats());
  assert.equal(r.status, 'unhealthy');
  assert.match(r.reasons[0], /slot 0 has not asked for work for 200s/);
  const busy = snap({ slots: [{ state: 'processing', lastClaimAt: at(100), jobStartedAt: at(595) }, { state: 'idle', lastClaimAt: at(599), jobStartedAt: null }] });
  assert.equal(check(busy, stats()).status, 'ok', 'a slot on a job does not poll, and that is fine');
});

test('a job that has run far too long is unhealthy', () => {
  const stuck = snap({ slots: [{ state: 'processing', lastClaimAt: at(100), jobStartedAt: at(200) }, { state: 'idle', lastClaimAt: at(599), jobStartedAt: null }] });
  const r = check(stuck, stats());
  assert.equal(r.status, 'unhealthy');
  assert.match(r.reasons[0], /one submission for 400s/);
});

test('five submissions in a row that could not be judged is unhealthy', () => {
  const r = check(snap({ recent: ['judged', 'failed', 'failed', 'failed', 'failed', 'unsaved'] }), stats());
  assert.equal(r.status, 'unhealthy');
  assert.match(r.reasons[0], /last 5 submissions/);
});

test('one success in the middle breaks the run', () => {
  assert.notEqual(check(snap({ recent: ['failed', 'failed', 'judged', 'failed', 'failed'] }), stats()).status, 'unhealthy');
});

test('a lot of recent failures without a run is degraded', () => {
  const r = check(snap({ recent: ['failed', 'judged', 'failed', 'judged', 'failed', 'judged', 'failed', 'judged'] }), stats());
  assert.equal(r.status, 'degraded');
  assert.match(r.reasons[0], /4 of the last 8/);
});

test('one failure in a healthy stream is nothing', () => {
  assert.equal(check(snap({ recent: ['judged', 'failed', 'judged', 'judged'] }), stats()).status, 'ok');
});

test('the queue backing up is degraded, and a stuck queue is unhealthy', () => {
  assert.equal(check(snap(), stats({ oldestQueuedAgeS: 119 })).status, 'ok');
  const slow = check(snap(), stats({ oldestQueuedAgeS: 150, queued: 12 }));
  assert.equal(slow.status, 'degraded');
  assert.match(slow.reasons[0], /oldest submission has waited 150s \(12 waiting\)/);
  const stuck = check(snap(), stats({ oldestQueuedAgeS: 700 }));
  assert.equal(stuck.status, 'unhealthy');
  assert.match(stuck.reasons[0], /queue is stuck/);
});

test('a big rejudge backlog alone never makes the queue look unhealthy', () => {
  assert.equal(check(snap(), stats({ rejudgeBacklog: 5000, oldestQueuedAgeS: 0 })).status, 'ok');
});

test('unknown queue numbers are reported, never treated as fine', () => {
  const r = check(snap(), null);
  assert.equal(r.status, 'degraded');
  assert.match(r.reasons[0], /unavailable.*0016/);
});

test('the most serious reasons come first', () => {
  const r = check(snap({ claimErrors: 3, slots: [{ state: 'idle', lastClaimAt: at(300), jobStartedAt: null }] }), stats({ oldestQueuedAgeS: 130 }));
  assert.equal(r.status, 'unhealthy');
  assert.match(r.reasons[0], /slot 0/);
  assert.match(r.reasons[r.reasons.length - 1], /backing up/);
});

test('thresholds can be tightened', () => {
  const r = evaluateHealth(snap(), stats({ oldestQueuedAgeS: 30 }), at(600), { ...DEFAULT_THRESHOLDS, queueDegradedAgeS: 20 });
  assert.equal(r.status, 'degraded');
});

/* ---------- queue stats parsing ---------- */

test('queue stats are read strictly', () => {
  const good = { queued: 2, running: 1, rejudgeBacklog: 0, oldestQueuedAgeS: 5, judged15m: 9, failed15m: 1, waitP50S: 1.2, waitP95S: 4, judgeP50S: 2, judgeP95S: null };
  assert.deepEqual(parseQueueStats(good), { ...good });
  assert.equal(parseQueueStats({ ...good, queued: -1 }), null);
  assert.equal(parseQueueStats({ ...good, running: 'x' }), null);
  assert.equal(parseQueueStats({ ...good, oldestQueuedAgeS: undefined }), null);
  assert.equal(parseQueueStats(null), null);
  assert.equal(parseQueueStats('x'), null);
  assert.equal(parseQueueStats({}), null);
});

test('nothing judged recently gives null percentiles and zero counts', () => {
  const r = parseQueueStats({ queued: 0, running: 0, rejudgeBacklog: 0, oldestQueuedAgeS: 0, judged15m: 0, failed15m: 0, waitP50S: null, waitP95S: null, judgeP50S: null, judgeP95S: null });
  assert.deepEqual([r?.waitP50S, r?.judgeP95S, r?.judged15m], [null, null, 0]);
});

/* ---------- tuning from the environment ---------- */

import { thresholdsFromEnv } from '../../server/health.ts';

test('thresholds default when nothing is set, and can be overridden one by one', () => {
  assert.deepEqual(thresholdsFromEnv({}), DEFAULT_THRESHOLDS);
  const t = thresholdsFromEnv({ HEALTH_QUEUE_DEGRADED_S: '30', HEALTH_MAX_JOB_MS: ' 90000 ' });
  assert.equal(t.queueDegradedAgeS, 30);
  assert.equal(t.maxJobMs, 90000);
  assert.equal(t.maxNoClaimOkMs, DEFAULT_THRESHOLDS.maxNoClaimOkMs);
});

test('a malformed threshold is ignored, never turned into zero or NaN', () => {
  const t = thresholdsFromEnv({ HEALTH_MAX_JOB_MS: 'soon', HEALTH_FAILURE_RUN: '-3', HEALTH_STARTUP_GRACE_MS: '1.5', HEALTH_QUEUE_UNHEALTHY_S: '' });
  assert.deepEqual(t, DEFAULT_THRESHOLDS);
});
