import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outputsMatch, defaultPolicy } from '../../src/judge/engine/compare.ts';
import { PROBLEMS } from '../../src/judge/data/problems.ts';

const T = { kind: 'tokens' } as const;
const L = { kind: 'lines' } as const;
const F = { kind: 'float' } as const;
const J = { kind: 'json' } as const;

/* Every row of the probe table in the audit (section 3.1) must now be rejected by the default policy. */
test('audit probes: strict default rejects near misses and reformatting', () => {
  assert.equal(outputsMatch('1000000000000000001', '1000000000000000000', T), false); // above 2^53
  assert.equal(outputsMatch('5.0000001', '5', T), false);
  assert.equal(outputsMatch('5.0', '5', T), false);
  assert.equal(outputsMatch('0x10', '16', T), false);
  assert.equal(outputsMatch('1e3', '1000', T), false);
  assert.equal(outputsMatch('05', '5', T), false);
});

test('lines policy keeps line structure', () => {
  assert.equal(outputsMatch('1\n2 3', '1 2\n3', L), false);
  assert.equal(outputsMatch('1 2\n3', '1 2\n3', L), true);
  assert.equal(outputsMatch('a  b', 'a b', L), false); // inner spacing counts
  assert.equal(outputsMatch('a b  \r\n\r\n', 'a b', L), true); // trailing spaces, CRLF, trailing blank lines do not
  assert.equal(outputsMatch('\na b', 'a b', L), false); // a leading blank line does
});

test('tokens policy ignores only whitespace layout', () => {
  assert.equal(outputsMatch('1\n2 3', '1 2\n3', T), true);
  assert.equal(outputsMatch('  7  \n', '7', T), true);
  assert.equal(outputsMatch('', '5', T), false);
  assert.equal(outputsMatch('5 6', '5', T), false);
});

test('integers are exact in every numeric policy', () => {
  assert.equal(outputsMatch('1000000000000000001', '1000000000000000000', F), false);
  assert.equal(outputsMatch('1000000000000000001', '1000000000000000001', F), true);
  assert.equal(outputsMatch('[1000000000000000001]', '[1000000000000000000]', J), false);
  assert.equal(outputsMatch('-9223372036854775808', '-9223372036854775807', F), false);
});

test('float policy: tolerance, relative tolerance, strict syntax', () => {
  assert.equal(outputsMatch('3.1415926', '3.14159265', { kind: 'float', absEps: 1e-6 }), true);
  assert.equal(outputsMatch('3.14', '3.14159265', { kind: 'float', absEps: 1e-6 }), false);
  assert.equal(outputsMatch('1000000.5', '1000000.4', { kind: 'float', absEps: 0, relEps: 1e-6 }), true);
  assert.equal(outputsMatch('5.0', '5', F), true);
  assert.equal(outputsMatch('0x10', '16', F), false);
  assert.equal(outputsMatch('NaN', '0', F), false);
  assert.equal(outputsMatch('Infinity', 'Infinity', F), true); // identical text still matches as text
  assert.equal(outputsMatch('1e999', '1e998', F), false); // overflow is never "close"
  assert.equal(outputsMatch('1.5 abc', '1.5 abd', F), false); // non-numbers are exact
  assert.equal(outputsMatch('1.5\n2.5', '1.5 2.5', F), true);
});

test('json policy: structure, key order, types, garbage', () => {
  assert.equal(outputsMatch('{"b":2,"a":1}', '{"a":1,"b":2}', J), true);
  assert.equal(outputsMatch('[1,2]', '[1, 2]', J), true);
  assert.equal(outputsMatch('"1"', '1', J), false);
  assert.equal(outputsMatch('true', 'true', J), true);
  assert.equal(outputsMatch('null', 'null', J), true);
  assert.equal(outputsMatch('[0.1,0.2]', '[0.1000000001,0.2]', J), true);
  assert.equal(outputsMatch('[1,2', '[1,2]', J), false);
  assert.equal(outputsMatch('[1,2] extra', '[1,2]', J), false);
  assert.equal(outputsMatch('', '[1]', J), false);
  assert.equal(outputsMatch('{"a":1,"a":2}', '{"a":2}', J), false); // duplicate keys rejected
  assert.equal(outputsMatch('[1,2,3]', '[1,2]', J), false);
});

test('defaults: stdio is strict tokens, function is json', () => {
  assert.deepEqual(defaultPolicy('stdio'), { kind: 'tokens' });
  assert.deepEqual(defaultPolicy('function'), { kind: 'json' });
});

/* Data guard: the policy must never reject a problem's own reference answers (and never accept a perturbed one). */
test('every real problem accepts its own expected outputs under its policy', () => {
  for (const p of PROBLEMS) {
    const policy = p.compare ?? defaultPolicy(p.mode);
    const outs = p.tests.map((t) => t.output);
    for (const o of outs) {
      assert.equal(outputsMatch(o, o, policy), true, `${p.id}: "${o}" rejects itself`);
      assert.equal(outputsMatch(o + '\r\n', o, policy), true, `${p.id}: trailing newline`);
    }
  }
});

test('integer-only stdio problems reject a +1 answer', () => {
  for (const p of PROBLEMS.filter((x) => x.mode === 'stdio')) {
    const policy = p.compare ?? defaultPolicy(p.mode);
    for (const t of p.tests) {
      if (!/^-?\d+$/.test(t.output.trim())) continue;
      const wrong = (BigInt(t.output.trim()) + 1n).toString();
      assert.equal(outputsMatch(wrong, t.output, policy), false, `${p.id}: accepted ${wrong} for ${t.output}`);
    }
  }
});
