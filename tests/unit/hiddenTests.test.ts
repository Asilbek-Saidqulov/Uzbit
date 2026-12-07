import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PROBLEMS } from '../../src/judge/data/problems.ts';
import { HIDDEN_TESTS } from '../../api/_data/hiddenTests.ts';
import { MAX_TESTS } from '../../src/judge/engine/serverJudge.ts';

/* The hidden tests are what stop a rated solve from being faked. These tests guard them. */

test('the browser catalog holds only example tests', () => {
  for (const p of PROBLEMS) {
    assert.ok(p.tests.length > 0, `${p.id} has no examples`);
    for (const t of p.tests) assert.equal(t.example, true, `${p.id} ships a non-example test to the browser`);
  }
});

test('every problem has plenty of hidden tests, and no more than one judge batch can hold', () => {
  for (const p of PROBLEMS) {
    const hidden = HIDDEN_TESTS[p.id] ?? [];
    assert.ok(hidden.length >= 8, `${p.id} has only ${hidden.length} hidden tests`);
    assert.ok(p.tests.length + hidden.length <= MAX_TESTS, `${p.id} has too many tests`);
  }
});

test('hidden tests belong to real problems and are well formed', () => {
  const ids = new Set(PROBLEMS.map((p) => p.id));
  for (const [id, list] of Object.entries(HIDDEN_TESTS)) {
    assert.ok(ids.has(id), `hidden tests for unknown problem ${id}`);
    for (const t of list) {
      assert.equal(typeof t.input, 'string');
      assert.equal(typeof t.output, 'string');
      assert.ok(t.output.length > 0, `${id} has a test with no expected output`);
    }
  }
});

test('no test repeats another test of the same problem', () => {
  for (const p of PROBLEMS) {
    const inputs = [...p.tests, ...(HIDDEN_TESTS[p.id] ?? [])].map((t) => t.input);
    assert.equal(new Set(inputs).size, inputs.length, `${p.id} has a repeated test input`);
  }
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|jsx|json|html)$/.test(name) && !/\.test\.ts$/.test(name) ? [full] : [];
  });
}

test('nothing the browser loads can reach the hidden tests', () => {
  const offenders = sourceFiles(join(import.meta.dirname, '../../src')).filter((f) => /hiddenTests|api\/_data|_data\/hidden/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(offenders, [], 'client code must never import the hidden tests');
});
