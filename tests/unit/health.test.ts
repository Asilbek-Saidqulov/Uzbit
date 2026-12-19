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
    counts: { claimed: 4, judged: 3, failed: 1, retried: 0, lost: 0, unsaved: 0 },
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

/* ---------- the judge: circuit breaker, paused slots, retried jobs ---------- */

import type { BreakerSnapshot } from '../../server/judgeBreaker.ts';

const breaker = (state: BreakerSnapshot['state'], openForS: number, nowS = 600): BreakerSnapshot => ({ state, openSince: at(nowS - openForS), failures: 0, lastReason: 'the judge answered HTTP 503', opened: 1, probes: 2 });
const withBreaker = (b: BreakerSnapshot | null, over: Partial<WorkerSnapshot> = {}) => snap({ judge: { breaker: b, budget: null }, ...over });
const pausedSlots = (nowS = 600): WorkerSnapshot['slots'] => [{ state: 'paused', lastClaimAt: at(nowS - 300), jobStartedAt: null }, { state: 'paused', lastClaimAt: at(nowS - 300), jobStartedAt: null }];

test('a closed breaker, or no breaker, says nothing', () => {
  assert.deepEqual(check(withBreaker(breaker('closed', 0)), stats()), { status: 'ok', reasons: [] });
  assert.deepEqual(check(withBreaker(null), stats()), { status: 'ok', reasons: [] });
});

test('an open breaker is degraded at once, and says why and for how long', () => {
  const r = check(withBreaker(breaker('open', 10)), stats());
  assert.equal(r.status, 'degraded');
  assert.match(r.reasons.join(' '), /judge is failing.*waiting for it to recover.*10s.*HTTP 503/);
});

test('an open breaker is unhealthy once it has been open longer than the limit', () => {
  assert.equal(check(withBreaker(breaker('open', 119)), stats()).status, 'degraded');
  const r = check(withBreaker(breaker('open', 121)), stats());
  assert.equal(r.status, 'unhealthy');
  assert.match(r.reasons.join(' '), /failing for 121s.*no submissions are being taken/);
});

test('a half-open breaker is degraded however long it has been, since the judge answered a probe', () => {
  const r = check(withBreaker(breaker('half_open', 500)), stats());
  assert.equal(r.status, 'degraded');
  assert.match(r.reasons.join(' '), /testing whether it recovered/);
});

test('slots paused by the breaker are not reported as a dead queue or a dead loop', () => {
  // Nobody has claimed for 300 s, which would be unhealthy twice over if the slots were merely idle.
  const s = withBreaker(breaker('open', 30), { slots: pausedSlots(), lastClaimOkAt: at(300) });
  const r = check(s, stats({ queued: 4, oldestQueuedAgeS: 20 }));
  assert.equal(r.status, 'degraded', r.reasons.join(' | '));
  assert.ok(r.reasons.every((x) => !/not been reachable|stopped asking/.test(x)), r.reasons.join(' | '));
  // Control: the same silence on idle slots IS unhealthy.
  const idle = snap({ slots: [{ state: 'idle', lastClaimAt: at(300), jobStartedAt: null }], lastClaimOkAt: at(300) });
  assert.equal(check(idle, stats()).status, 'unhealthy');
});

test('one paused slot does not hide a database that nobody can reach', () => {
  const s = snap({ slots: [{ state: 'paused', lastClaimAt: at(300), jobStartedAt: null }, { state: 'idle', lastClaimAt: at(1), jobStartedAt: null }], lastClaimOkAt: at(300), claimErrors: 30 });
  assert.equal(check(s, null).status, 'unhealthy');
});

test('jobs handed back for a retry count as failing to judge, like failed ones', () => {
  const five = check(snap({ recent: ['judged', 'retried', 'retried', 'failed', 'retried', 'retried'] }), stats());
  assert.equal(five.status, 'unhealthy');
  assert.match(five.reasons.join(' '), /last 5 submissions could not be judged/);
  assert.equal(check(snap({ recent: ['retried', 'retried', 'retried', 'retried', 'judged'] }), stats()).status, 'degraded', 'a success breaks the run (not unhealthy), but 4 of the last 5 failing is still worth a warning');
  assert.equal(check(snap({ recent: ['retried', 'retried', 'retried', 'judged', 'judged'] }), stats()).status, 'ok', '3 of 5 is not');
  const half = check(snap({ recent: ['judged', 'retried', 'judged', 'retried', 'judged', 'retried', 'judged', 'retried', 'judged', 'retried'] }), stats());
  assert.equal(half.status, 'degraded', 'half of the last 10');
  const some = check(snap({ recent: ['judged', 'retried', 'judged', 'retried', 'judged', 'retried', 'judged', 'retried', 'judged', 'judged'] }), stats());
  assert.equal(some.status, 'ok', '4 of 10 is under the line');
});

test('the judge-down limit can be set from the environment', async () => {
  const { thresholdsFromEnv } = await import('../../server/health.ts');
  assert.equal(thresholdsFromEnv({}).maxJudgeDownMs, 120_000);
  assert.equal(thresholdsFromEnv({ HEALTH_MAX_JUDGE_DOWN_MS: '30000' }).maxJudgeDownMs, 30_000);
  assert.equal(thresholdsFromEnv({ HEALTH_MAX_JUDGE_DOWN_MS: 'soon' }).maxJudgeDownMs, 120_000);
  const r = evaluateHealth(withBreaker(breaker('open', 40)), stats(), at(600), thresholdsFromEnv({ HEALTH_MAX_JUDGE_DOWN_MS: '30000' }));
  assert.equal(r.status, 'unhealthy');
});
