import test from 'node:test';
import assert from 'node:assert';
import { claimErrorFrom, formatRank, myProfileFromRow, publicProfileFromRow, rankLeaderboardRows } from './profileTypes.ts';

test('a profile row becomes a profile, with bad numbers made safe', () => {
  const p = myProfileFromRow({ username: 'aziz', username_changed_at: null, rating: 42, xp: '7', solved: -3, lessons_done: 2.9, created_at: '2026-12-01T00:00:00Z' });
  assert.deepStrictEqual(p, { username: 'aziz', usernameChangedAt: null, rating: 42, xp: 0, solved: 0, lessonsDone: 2, createdAt: '2026-12-01T00:00:00Z' });
  assert.strictEqual(myProfileFromRow(null), null);
  assert.strictEqual(myProfileFromRow('nope'), null);
});

test('a public profile needs a username', () => {
  assert.strictEqual(publicProfileFromRow({ rating: 5 }), null);
  assert.strictEqual(publicProfileFromRow({ username: '' }), null);
  const p = publicProfileFromRow({ username: 'aziz', rating: 5, xp: 10, solved: 1, lessons_done: 1, created_at: '2026-12-01T00:00:00Z' });
  assert.deepStrictEqual(p, { username: 'aziz', rating: 5, xp: 10, solved: 1, lessonsDone: 1, createdAt: '2026-12-01T00:00:00Z' });
});

test('errors from set_username map to a reason', () => {
  assert.strictEqual(claimErrorFrom({ message: 'username_taken' }), 'taken');
  assert.strictEqual(claimErrorFrom({ message: 'duplicate key', code: '23505' }), 'taken');
  assert.strictEqual(claimErrorFrom({ message: 'changed_recently' }), 'too_soon');
  assert.strictEqual(claimErrorFrom({ message: 'reserved_username' }), 'reserved');
  assert.strictEqual(claimErrorFrom({ message: 'invalid_username' }), 'invalid');
  assert.strictEqual(claimErrorFrom({ message: 'not_signed_in' }), 'not_signed_in');
  assert.strictEqual(claimErrorFrom({ message: 'boom' }), 'unknown');
  assert.strictEqual(claimErrorFrom(null), 'unknown');
});

test('formatRank zero-pads single digits and guards non-positive numbers', () => {
  assert.strictEqual(formatRank(1), '#01');
  assert.strictEqual(formatRank(9), '#09');
  assert.strictEqual(formatRank(10), '#10');
  assert.strictEqual(formatRank(0), '#01');
});

test('rankLeaderboardRows sorts by rating or xp, handles ties, and derives tier', () => {
  const rows = [
    { rating: 500 },
    { username: '' },
    { username: 'bob', rating: 90, xp: 100, solved: 3, lessons_done: 2, created_at: '2026-12-02T00:00:00Z' },
    { username: 'ada', rating: 180, xp: 190, solved: 5, lessons_done: 2, created_at: '2026-12-01T00:00:00Z' },
    { username: 'carl', rating: 90, xp: 100, solved: 3, lessons_done: 2, created_at: '2026-12-01T00:00:00Z' },
    { username: 'dana', rating: 30, xp: 240, solved: 1, lessons_done: 42, created_at: '2026-12-03T00:00:00Z' },
  ];

  const byRating = rankLeaderboardRows(rows, 'rating');
  assert.deepStrictEqual(
    byRating.map((e) => [e.rank, e.username, e.tier.tier.name]),
    [
      [1, 'ada', 'Expert'],
      [2, 'carl', 'Specialist'],
      [2, 'bob', 'Specialist'],
      [4, 'dana', 'Pupil'],
    ]
  );

  const byXp = rankLeaderboardRows(rows, 'xp');
  assert.deepStrictEqual(
    byXp.map((e) => [e.rank, e.username, e.xp]),
    [
      [1, 'dana', 240],
      [2, 'ada', 190],
      [3, 'carl', 100],
      [3, 'bob', 100],
    ]
  );
});
