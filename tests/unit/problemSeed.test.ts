import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSeedSql } from '../../scripts/problemSeed.ts';
import { PROBLEMS } from '../../src/judge/data/problems.ts';
import { SAMPLE } from './catalogHelpers.ts';

const SEED_FILE = join(import.meta.dirname, '../../supabase/migrations/0020_seed_problems.sql');

test('the seed migration is exactly what the generator produces from the built-in problems (run `npm run seed:problems` if this fails)', () => {
  assert.equal(readFileSync(SEED_FILE, 'utf8'), buildSeedSql(PROBLEMS));
});

test('the generator is deterministic', () => {
  assert.equal(buildSeedSql(PROBLEMS), buildSeedSql(PROBLEMS));
});

test('it seeds every problem, as version 1, and never overwrites or re-publishes what a person changed', () => {
  const sql = buildSeedSql(PROBLEMS);
  assert.equal((sql.match(/on conflict \(id\) do nothing/g) ?? []).length, 1);
  assert.equal((sql.match(/on conflict \(problem_id, version\) do nothing/g) ?? []).length, 1);
  assert.match(sql, /where status = 'draft' and current_version is null/);
  for (const p of PROBLEMS) assert.ok(sql.includes(`$u$${p.id}$u$`), p.id);
});

test('text that could break the quoting is refused instead of written', () => {
  assert.throws(() => buildSeedSql([{ ...SAMPLE, statement: 'costs $u$ a lot' }]), /Cannot seed text containing/);
  assert.throws(() => buildSeedSql([{ ...SAMPLE, starters: { python: 'x = "$u$"' } }]), /Cannot seed text containing/);
  assert.throws(() => buildSeedSql([{ ...SAMPLE, tests: [{ input: '$u$', output: '1' }] }]), /Cannot seed text containing/);
});

test('duplicate ids or codes are refused', () => {
  assert.throws(() => buildSeedSql([SAMPLE, SAMPLE]), /Duplicate problem id/);
  assert.throws(() => buildSeedSql([SAMPLE, { ...SAMPLE, id: 'other' }]), /Duplicate problem code/);
});
