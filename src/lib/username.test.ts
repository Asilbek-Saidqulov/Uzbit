import test from 'node:test';
import assert from 'node:assert';
import { normalizeUsername, RESERVED_USERNAMES, suggestUsername, usernameChangeStatus, validateUsername } from './username.ts';

test('a good username is accepted and lowercased', () => {
  assert.deepStrictEqual(validateUsername('  Aziz_01 '), { ok: true, value: 'aziz_01' });
  assert.strictEqual(normalizeUsername(' ABC '), 'abc');
});

test('length limits are 3 to 20', () => {
  assert.strictEqual(validateUsername('ab').ok, false);
  assert.strictEqual(validateUsername('abc').ok, true);
  assert.strictEqual(validateUsername('a'.repeat(20)).ok, true);
  const long = validateUsername('a'.repeat(21));
  assert.ok(!long.ok && long.problem === 'too_long');
});

test('only a–z, digits and underscores are allowed', () => {
  for (const bad of ['aziz!', 'az iz', 'aziz-k', 'азиз', 'ali@uz', 'a.b.c']) {
    const r = validateUsername(bad);
    assert.ok(!r.ok && r.problem === 'bad_characters', bad);
  }
});

test('a username starts with a letter and has tidy underscores', () => {
  assert.ok(!validateUsername('1aziz').ok && (validateUsername('1aziz') as { problem: string }).problem === 'bad_start');
  assert.ok(!validateUsername('_aziz').ok);
  assert.ok(!validateUsername('aziz_').ok && (validateUsername('aziz_') as { problem: string }).problem === 'bad_underscore');
  assert.ok(!validateUsername('az__iz').ok);
  assert.ok(validateUsername('az_iz').ok);
});

test('reserved words are refused in any case', () => {
  for (const word of ['admin', 'ADMIN', 'Uzbit', 'dashboard']) {
    const r = validateUsername(word);
    assert.ok(!r.ok && r.problem === 'reserved', word);
  }
  // Every reserved word long enough to be a username must be refused as reserved.
  for (const word of RESERVED_USERNAMES.filter((w) => w.length >= 3)) {
    const r = validateUsername(word);
    assert.ok(!r.ok && r.problem === 'reserved', word);
  }
  // Short reserved words such as "u" and "me" are already too short.
  assert.ok(!validateUsername('u').ok && !validateUsername('me').ok);
});

test('suggestions are always valid usernames', () => {
  const fixed = () => 0.5;
  const cases: (string | null | undefined)[][] = [
    ['Aziz'],
    ['aziz.karimov@example.com'],
    [undefined, 'a@b.c'],
    ['Азиз', 'azizbek99@mail.uz'],
    ['Азиз'],
    ['1234'],
    ['admin'],
    ['x'],
    [null, undefined],
    ['A very long name that goes on and on forever'],
  ];
  for (const sources of cases) {
    const s = suggestUsername(sources, fixed);
    assert.ok(validateUsername(s).ok, `${JSON.stringify(sources)} gave ${s}`);
  }
  assert.strictEqual(suggestUsername(['Aziz'], fixed), 'aziz5500');
  assert.strictEqual(suggestUsername(['Azizbek Karimov'], fixed), 'azizbek_karimov');
  assert.strictEqual(suggestUsername(['Азиз', 'azizbek99@mail.uz'], fixed), 'azizbek99_mail_uz');
});

test('the first choice is free; a change waits 30 days', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  assert.deepStrictEqual(usernameChangeStatus(null, null, now), { allowed: true });
  assert.deepStrictEqual(usernameChangeStatus('aziz', null, now), { allowed: true });
  const recent = usernameChangeStatus('aziz', '2026-12-01T12:00:00Z', now);
  assert.strictEqual(recent.allowed, false);
  assert.strictEqual(recent.nextAt?.toISOString(), '2026-12-31T12:00:00.000Z');
  assert.strictEqual(usernameChangeStatus('aziz', '2026-10-01T00:00:00Z', now).allowed, true);
});
