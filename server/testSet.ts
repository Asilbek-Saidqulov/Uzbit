import { createHash } from 'node:crypto';

/**
 * A fingerprint of the exact tests a submission was judged against: the examples then the hidden tests, in order, each
 * test's input and output. Two judgings with the same hash used the same tests; a different hash means a test changed
 * (so an older verdict may no longer mean what it did).
 *
 * The hash is one-way, so storing it next to a verdict reveals nothing about the tests.
 */
export function testSetHash(tests: readonly { input: string; output: string }[]): string {
  const h = createHash('sha256');
  for (const t of tests) {
    // Length-prefixed, so ("ab","c") and ("a","bc") can never produce the same bytes.
    h.update(`${Buffer.byteLength(t.input)}:${t.input}${Buffer.byteLength(t.output)}:${t.output}`);
  }
  return h.digest('hex');
}
