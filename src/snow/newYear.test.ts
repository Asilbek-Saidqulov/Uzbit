import test from 'node:test';
import assert from 'node:assert';
import { newYearState, partsFromMs } from './newYear.ts';

test('splits a span of time into days, hours, minutes and seconds', () => {
  assert.deepStrictEqual(partsFromMs(((27 * 24 + 12) * 3600 + 5 * 60 + 9) * 1000), { days: 27, hours: 12, minutes: 5, seconds: 9 });
  assert.deepStrictEqual(partsFromMs(-5000), { days: 0, hours: 0, minutes: 0, seconds: 0 });
});

test('counts down to midnight on 1 January through December', () => {
  const s = newYearState(new Date(2026, 11, 4, 12, 0, 0));
  if (!s || s.kind !== 'countdown') return assert.fail('expected a countdown');
  assert.deepStrictEqual(s.parts, { days: 27, hours: 12, minutes: 0, seconds: 0 });
});

test('reaches zero on the last second of the year', () => {
  const s = newYearState(new Date(2026, 11, 31, 23, 59, 50));
  if (!s || s.kind !== 'countdown') return assert.fail('expected a countdown');
  assert.deepStrictEqual(s.parts, { days: 0, hours: 0, minutes: 0, seconds: 10 });
});

test('says hello on 1 January and shows nothing in the summer', () => {
  assert.deepStrictEqual(newYearState(new Date(2027, 0, 1, 9, 30)), { kind: 'hello' });
  assert.strictEqual(newYearState(new Date(2026, 6, 1)), null);
  assert.strictEqual(newYearState(new Date(2027, 0, 2)), null);
});

test('forcing it shows a countdown on any other day', () => {
  const s = newYearState(new Date(2026, 6, 1), true);
  if (!s || s.kind !== 'countdown') return assert.fail('expected a countdown');
  assert.ok(s.parts.days > 150);
});
