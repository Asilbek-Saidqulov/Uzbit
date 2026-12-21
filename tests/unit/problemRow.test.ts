import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROBLEM_ID, parseProblemRow } from '../../src/judge/catalog/problemRow.ts';
import { PROBLEMS } from '../../src/judge/data/problems.ts';
import { FUNCTION_SAMPLE, SAMPLE, toRow } from './catalogHelpers.ts';

test('every built-in problem survives the trip through a database row unchanged, plus its version', () => {
  assert.equal(PROBLEMS.length, 15);
  for (const p of PROBLEMS) {
    const parsed = parseProblemRow(toRow(p, 7));
    assert.ok(parsed.ok, parsed.ok ? '' : parsed.error);
    if (parsed.ok) assert.deepEqual(parsed.problem, { ...p, version: 7 }, p.id);
  }
});

test('every built-in problem id fits the id rule the database enforces', () => {
  for (const p of PROBLEMS) assert.match(p.id, PROBLEM_ID, p.id);
});

test('a null hint, entry function and compare become "not set"', () => {
  const parsed = parseProblemRow({ ...toRow(SAMPLE), hint: null, compare: null, entry_function: null });
  assert.ok(parsed.ok);
  if (parsed.ok) {
    assert.equal(parsed.problem.hint, '');
    assert.equal('compare' in parsed.problem, false);
    assert.equal('entryFunction' in parsed.problem, false);
  }
});

test('fields the mapper does not know about are ignored', () => {
  assert.ok(parseProblemRow({ ...toRow(SAMPLE), published_at: 'x', something_new: 1 }).ok);
});

const refuse = (label: string, change: Record<string, unknown>, expected: RegExp, base = toRow(SAMPLE)) => {
  const parsed = parseProblemRow({ ...base, ...change });
  assert.equal(parsed.ok, false, `${label} should be refused`);
  if (!parsed.ok) assert.match(parsed.error, expected, label);
};

test('a row that is not exactly right is refused, with a reason', () => {
  assert.equal(parseProblemRow(null).ok, false);
  assert.equal(parseProblemRow('x').ok, false);
  assert.equal(parseProblemRow([]).ok, false);
  refuse('no id', { id: undefined }, /invalid id/);
  refuse('upper-case id', { id: 'Ab-Sum' }, /invalid id/);
  refuse('id with a space', { id: 'ab sum' }, /invalid id/);
  refuse('id too long', { id: 'a'.repeat(65) }, /invalid id/);
  refuse('empty code', { code: '' }, /invalid code/);
  refuse('code too long', { code: 'x'.repeat(25) }, /invalid code/);
  refuse('version 0', { version: 0 }, /invalid version/);
  refuse('fractional version', { version: 1.5 }, /invalid version/);
  refuse('version as text', { version: '1' }, /invalid version/);
  refuse('blank title', { title: '  ' }, /title is required/);
  refuse('title a number', { title: 5 }, /title is required/);
  refuse('difficulty', { difficulty: 'extreme' }, /invalid difficulty/);
  refuse('tags not a list', { tags: 'math' }, /tags/);
  refuse('a tag that is a number', { tags: ['math', 3] }, /tags/);
  refuse('time limit 0', { time_limit_ms: 0 }, /time limit/);
  refuse('time limit too high', { time_limit_ms: 20_001 }, /time limit/);
  refuse('time limit as text', { time_limit_ms: '1000' }, /time limit/);
  refuse('memory 0', { memory_mb: 0 }, /memory limit/);
  refuse('memory too high', { memory_mb: 1025 }, /memory limit/);
  refuse('blank statement', { statement: '' }, /statement is required/);
  refuse('input spec missing', { input_spec: null }, /descriptions are required/);
  refuse('hint a number', { hint: 5 }, /hint/);
  refuse('mode', { mode: 'interactive' }, /invalid mode/);
  refuse('entry function a number', { entry_function: 5 }, /entry function/);
  refuse('languages empty', { languages: [] }, /invalid languages/);
  refuse('unknown language', { languages: ['python', 'cobol'] }, /invalid languages/);
  refuse('languages not a list', { languages: 'python' }, /invalid languages/);
  refuse('a language twice', { languages: ['python', 'python'] }, /listed twice/);
  refuse('starters a list', { starters: [] }, /starters/);
  refuse('starter for an unknown language', { starters: { cobol: 'x' } }, /starter code for cobol/);
  refuse('starter that is not text', { starters: { python: 5 } }, /starter code for python/);
  refuse('public tests not a list', { public_tests: {} }, /public_tests/);
  refuse('a test without output', { public_tests: [{ input: '1' }] }, /public test 0/);
  refuse('a test with example as text', { public_tests: [{ input: '1', output: '2', example: 'yes' }] }, /example/);
  refuse('a test with a numeric name', { public_tests: [{ input: '1', output: '2', name: 5 }] }, /name/);
});

test('a function problem needs an entry function', () => {
  refuse('missing', { entry_function: null }, /needs an entry function/, toRow(FUNCTION_SAMPLE));
  refuse('empty', { entry_function: '' }, /needs an entry function/, toRow(FUNCTION_SAMPLE));
  assert.ok(parseProblemRow(toRow(FUNCTION_SAMPLE)).ok);
});

test('comparison rules: the four kinds are understood, anything else is refused', () => {
  const ok = (compare: unknown) => parseProblemRow({ ...toRow(SAMPLE), compare });
  const tokens = ok({ kind: 'tokens' });
  assert.ok(tokens.ok && tokens.problem.compare?.kind === 'tokens');
  const lines = ok({ kind: 'lines', junk: 1 });
  assert.ok(lines.ok);
  if (lines.ok) assert.deepEqual(lines.problem.compare, { kind: 'lines' }, 'unknown keys are dropped');
  const float = ok({ kind: 'float', absEps: 1e-6, relEps: 1e-9 });
  assert.ok(float.ok);
  if (float.ok) assert.deepEqual(float.problem.compare, { kind: 'float', absEps: 1e-6, relEps: 1e-9 });
  const json = ok({ kind: 'json', absEps: 0.5 });
  assert.ok(json.ok);
  if (json.ok) assert.deepEqual(json.problem.compare, { kind: 'json', absEps: 0.5 });
  for (const bad of [{ kind: 'fuzzy' }, { kind: 'float', absEps: -1 }, { kind: 'float', relEps: '1e-6' }, { kind: 'json', absEps: null }, 'tokens', [], { }]) {
    assert.equal(ok(bad).ok, false, JSON.stringify(bad));
  }
});
