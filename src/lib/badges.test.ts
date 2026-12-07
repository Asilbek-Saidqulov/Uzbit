import test from 'node:test';
import assert from 'node:assert';
import { badgesFor, type BadgeInput } from './badges.ts';

const base: BadgeInput = { solved: 0, lessonsDone: 0, createdAt: '2027-03-01T00:00:00Z', totalProblems: 15, totalLessons: 21 };
const earned = (input: BadgeInput) => badgesFor(input).filter((b) => b.earned).map((b) => b.id);

test('a brand new person has no badges', () => {
  assert.deepStrictEqual(earned(base), []);
});

test('lesson and problem badges unlock at their thresholds', () => {
  assert.deepStrictEqual(earned({ ...base, lessonsDone: 1 }), ['first-lesson']);
  assert.deepStrictEqual(earned({ ...base, lessonsDone: 10 }), ['first-lesson', 'ten-lessons']);
  assert.ok(earned({ ...base, lessonsDone: 21 }).includes('all-lessons'));
  assert.deepStrictEqual(earned({ ...base, solved: 1 }), ['first-solve']);
  assert.deepStrictEqual(earned({ ...base, solved: 5 }), ['first-solve', 'five-solved']);
  assert.ok(earned({ ...base, solved: 15 }).includes('all-problems'));
  assert.ok(!earned({ ...base, solved: 14 }).includes('all-problems'));
});

test('only people who joined in 2026 are founding members', () => {
  assert.ok(earned({ ...base, createdAt: '2026-11-20T10:00:00Z' }).includes('founding'));
  assert.ok(!earned({ ...base, createdAt: '2027-01-02T10:00:00Z' }).includes('founding'));
  assert.ok(!earned({ ...base, createdAt: new Date(0).toISOString() }).includes('founding'), 'an unknown date is not a founding date');
  assert.ok(!earned({ ...base, createdAt: 'nonsense' }).includes('founding'));
});

test('an empty catalog never awards "every" badges', () => {
  assert.deepStrictEqual(earned({ ...base, totalProblems: 0, totalLessons: 0 }), []);
});

test('locked badges say what to do', () => {
  for (const b of badgesFor(base)) assert.ok(b.hint.length > 0, b.id);
});
