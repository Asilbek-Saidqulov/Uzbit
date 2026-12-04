import test from 'node:test';
import assert from 'node:assert';
import { claimErrorFrom, myProfileFromRow, publicProfileFromRow } from './profileTypes.ts';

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
