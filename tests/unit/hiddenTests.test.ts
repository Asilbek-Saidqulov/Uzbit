import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PROBLEMS } from '../../src/judge/data/problems.ts';
import { MAX_TESTS } from '../../src/judge/engine/serverJudge.ts';

/* Hidden tests now live in the service-role-only hidden_tests table.
   These checks only cover the public example tests that ship to the browser. */

test('the browser catalog holds only example tests', () => {
  for (const p of PROBLEMS) {
    assert.ok(p.tests.length > 0, `${p.id} has no examples`);
    for (const t of p.tests) assert.equal(t.example, true, `${p.id} ships a non-example test to the browser`);
  }
});

test('example tests are well formed and not too many', () => {
  for (const p of PROBLEMS) {
    assert.ok(p.tests.length <= MAX_TESTS, `${p.id} has too many example tests`);
    for (const t of p.tests) {
      assert.equal(typeof t.input, 'string');
      assert.equal(typeof t.output, 'string');
      assert.ok(t.output.length > 0, `${p.id} has a test with no expected output`);
    }
  }
});

test('no example test repeats another example of the same problem', () => {
  for (const p of PROBLEMS) {
    const inputs = p.tests.map((t) => t.input);
    assert.equal(new Set(inputs).size, inputs.length, `${p.id} has a repeated example input`);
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
