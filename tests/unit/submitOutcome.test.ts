import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomeFromResponse } from '../../src/lib/submitOutcome.ts';

const input = { problemId: 'ab-sum', language: 'python' as const, code: 'print(1)' };
const good = { ok: true, attempt: { id: 'a1', at: 1_700_000_000_000 }, verdict: 'accepted', message: 'All tests passed.', passed: 14, total: 14, maxTimeMs: 120 };

test('a judged answer becomes a verified attempt', () => {
  const r = outcomeFromResponse(200, good, input);
  assert.equal(r.status, 'judged');
  if (r.status !== 'judged') return;
  assert.deepEqual(r.attempt, { id: 'a1', problemId: 'ab-sum', language: 'python', code: 'print(1)', verdict: 'accepted', passed: 14, total: 14, at: 1_700_000_000_000, verified: true });
  assert.equal(r.message, 'All tests passed.');
  assert.equal(r.maxTimeMs, 120);
});

test('a wrong answer is judged too, and still recorded as verified', () => {
  const r = outcomeFromResponse(200, { ...good, verdict: 'wrong_answer', message: 'Wrong answer on test 3 of 14.', passed: 2 }, input);
  assert.equal(r.status, 'judged');
  if (r.status === 'judged') assert.equal(r.attempt.verdict, 'wrong_answer');
});

test('no such endpoint, or a server without keys, means practice mode', () => {
  assert.deepEqual(outcomeFromResponse(404, null, input), { status: 'practice', reason: 'not_configured' });
  assert.deepEqual(outcomeFromResponse(405, null, input), { status: 'practice', reason: 'not_configured' });
  assert.deepEqual(outcomeFromResponse(503, { ok: false, error: 'not_configured', message: 'x' }, input), { status: 'practice', reason: 'not_configured' });
});

test('an expired session asks you to log in again', () => {
  const r = outcomeFromResponse(401, { ok: false, error: 'not_signed_in', message: 'Log in to submit for rating.' }, input);
  assert.equal(r.status, 'failed');
  if (r.status === 'failed') assert.match(r.message, /session has expired/i);
});

test("the server's own message is shown for rate limits, unsupported languages and a down judge", () => {
  for (const [status, error, message] of [
    [429, 'rate_limited', 'You can submit 8 times a minute. Try again soon.'],
    [422, 'unsupported_language', 'Rated submissions support Python, JavaScript, C++ and Rust.'],
    [503, 'unavailable', 'The judge service could not be reached.'],
  ] as const) {
    const r = outcomeFromResponse(status, { ok: false, error, message }, input);
    assert.deepEqual(r, { status: 'failed', message });
  }
});

test('an answer that cannot be read is a failure, never a verdict', () => {
  for (const body of [{ ok: true }, { ...good, verdict: 'unavailable' }, { ...good, verdict: 'made_up' }, { ...good, attempt: {} }, { ...good, passed: 'x' }, { ok: false }]) {
    assert.equal(outcomeFromResponse(200, body, input).status, 'failed', JSON.stringify(body));
  }
  const r = outcomeFromResponse(500, null, input);
  assert.equal(r.status, 'failed');
});

test('an HTML page where the endpoint should be means rated submissions are not set up', () => {
  assert.deepEqual(outcomeFromResponse(200, null, input), { status: 'practice', reason: 'not_configured' });
});

test('every verdict the server can return is readable by the client', () => {
  // The server's verdicts (see Verdict in src/judge/types.ts), except "unavailable", which is never saved or shown as a result.
  for (const verdict of ['accepted', 'wrong_answer', 'runtime_error', 'compile_error', 'time_limit', 'memory_limit']) {
    const r = outcomeFromResponse(200, { ...good, verdict }, input);
    assert.equal(r.status, 'judged', `${verdict} was rejected as unreadable`);
  }
});
