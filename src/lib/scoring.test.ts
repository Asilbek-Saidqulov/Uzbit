import test from 'node:test';
import assert from 'node:assert';
import { computeScore, gainFromAttempt, penaltyFor, scoreProblems, tierFor, tierIndex, TIERS, verifiedOnly, type Difficulty, type ScoringAttempt } from './scoring.ts';

const LEVELS: Record<string, Difficulty> = { a: 'easy', b: 'medium', c: 'hard' };
const level = (id: string) => LEVELS[id];
const at = (problemId: string, verdict: string, t: number): ScoringAttempt => ({ problemId, verdict, at: t });

test('a first-try solve earns the full points for its difficulty', () => {
  assert.strictEqual(computeScore([at('a', 'accepted', 1)], level, 0).rating, 10);
  assert.strictEqual(computeScore([at('b', 'accepted', 1)], level, 0).rating, 25);
  assert.strictEqual(computeScore([at('c', 'accepted', 1)], level, 0).rating, 50);
});

test('each failed try before the solve costs one point', () => {
  const s = scoreProblems([at('b', 'wrong_answer', 1), at('b', 'runtime_error', 2), at('b', 'time_limit', 3), at('b', 'accepted', 4)], level);
  assert.deepStrictEqual(s[0], { problemId: 'b', base: 25, failedTries: 2, penalty: 2, points: 23, solvedAt: 4 });
});

test('the penalty never takes more than 30% of the problem', () => {
  assert.strictEqual(penaltyFor(10, 99), 3);
  assert.strictEqual(penaltyFor(25, 99), 7);
  assert.strictEqual(penaltyFor(50, 99), 15);
  const many = Array.from({ length: 40 }, (_, i) => at('a', 'wrong_answer', i));
  assert.strictEqual(computeScore([...many, at('a', 'accepted', 100)], level, 0).rating, 7);
});

test('compile errors and an unavailable runner are not held against anyone', () => {
  const s = scoreProblems([at('a', 'compile_error', 1), at('a', 'unavailable', 2), at('a', 'accepted', 3)], level);
  assert.strictEqual(s[0].failedTries, 0);
  assert.strictEqual(s[0].points, 10);
});

test('only the first accepted solution counts; failures after it are free', () => {
  const s = scoreProblems([at('a', 'accepted', 5), at('a', 'wrong_answer', 6), at('a', 'accepted', 7)], level);
  assert.strictEqual(s.length, 1);
  assert.strictEqual(s[0].points, 10);
  assert.strictEqual(s[0].solvedAt, 5);
});

test('attempts need not arrive in order', () => {
  const s = scoreProblems([at('a', 'accepted', 9), at('a', 'wrong_answer', 2), at('a', 'wrong_answer', 4)], level);
  assert.strictEqual(s[0].failedTries, 2);
  assert.strictEqual(s[0].points, 8);
});

test('a problem that was never accepted, or is not in the catalog, earns nothing', () => {
  assert.strictEqual(computeScore([at('a', 'wrong_answer', 1), at('zzz', 'accepted', 2)], level, 0).rating, 0);
});

test('XP is the rating plus 5 for every finished lesson', () => {
  const s = computeScore([at('c', 'accepted', 1)], level, 4);
  assert.strictEqual(s.rating, 50);
  assert.strictEqual(s.xp, 70);
  assert.strictEqual(s.solved, 1);
  assert.strictEqual(s.lessonsDone, 4);
  // Lessons alone give XP and no rating.
  const lessonsOnly = computeScore([], level, 10);
  assert.strictEqual(lessonsOnly.rating, 0);
  assert.strictEqual(lessonsOnly.xp, 50);
});

test('a new attempt gains rating only the first time it is accepted', () => {
  const before = [at('b', 'wrong_answer', 1)];
  assert.strictEqual(gainFromAttempt(before, at('b', 'wrong_answer', 2), level), 0);
  assert.strictEqual(gainFromAttempt(before, at('b', 'accepted', 3), level), 24);
  assert.strictEqual(gainFromAttempt([...before, at('b', 'accepted', 3)], at('b', 'accepted', 4), level), 0);
});

test('tiers climb with the rating and report what is left', () => {
  assert.strictEqual(tierFor(0).tier.name, 'Newcomer');
  assert.strictEqual(tierFor(29).tier.name, 'Newcomer');
  assert.strictEqual(tierFor(30).tier.name, 'Pupil');
  assert.strictEqual(tierFor(299).tier.name, 'Expert');
  const top = tierFor(370);
  assert.strictEqual(top.tier.name, 'Master');
  assert.strictEqual(top.next, null);
  assert.strictEqual(top.share, 1);
  const mid = tierFor(45);
  assert.strictEqual(mid.next?.name, 'Specialist');
  assert.strictEqual(mid.toNext, 45);
  assert.strictEqual(mid.share, 0.25);
  assert.strictEqual(tierFor(-5).tier.name, 'Newcomer');
  assert.ok(TIERS.every((t, i) => i === 0 || t.min > TIERS[i - 1].min));
});

test('tierIndex is the position of the tier', () => {
  assert.strictEqual(tierIndex(0), 0);
  assert.strictEqual(tierIndex(30), 1);
  assert.strictEqual(tierIndex(300), TIERS.length - 1);
});

test('only verified attempts are kept for rating', () => {
  const list = [{ id: 1, verified: true }, { id: 2 }, { id: 3, verified: false }, { id: 4, verified: true }];
  assert.deepStrictEqual(verifiedOnly(list).map((a) => a.id), [1, 4]);
});
