import type { Rest } from './supabaseRest';

export interface HiddenTest {
  input: string;
  output: string;
}

/** The problem has no usable hidden tests. Judging must stop: with examples alone, a solution that hard-codes them would pass. */
export class TestsUnavailableError extends Error {
  constructor(problemId: string, why: string) {
    super(`Hidden tests for "${problemId}" are not usable: ${why}`);
    this.name = 'TestsUnavailableError';
  }
}

const isTest = (t: unknown): t is HiddenTest =>
  !!t && typeof t === 'object' && typeof (t as HiddenTest).input === 'string' && typeof (t as HiddenTest).output === 'string' && (t as HiddenTest).output.length > 0;

/**
 * Reads hidden tests from the service-role-only table, one problem at a time, and keeps them for a short while.
 * Fails closed: a missing row, an empty list or a malformed test is an error, never "no extra tests".
 */
export function createHiddenTestsLoader(rest: Rest, options: { ttlMs?: number; now?: () => number } = {}) {
  const ttlMs = options.ttlMs ?? 60_000;
  const now = options.now ?? Date.now;
  const cache = new Map<string, { at: number; tests: readonly HiddenTest[] }>();

  return {
    async forProblem(problemId: string): Promise<readonly HiddenTest[]> {
      const hit = cache.get(problemId);
      if (hit && now() - hit.at < ttlMs) return hit.tests;

      const rows = await rest.select<{ tests: unknown }[]>(`hidden_tests?problem_id=eq.${encodeURIComponent(problemId)}&select=tests`);
      const tests = rows?.[0]?.tests;
      if (!Array.isArray(tests)) throw new TestsUnavailableError(problemId, 'no row for this problem');
      if (tests.length === 0) throw new TestsUnavailableError(problemId, 'the list is empty');
      if (!tests.every(isTest)) throw new TestsUnavailableError(problemId, 'a test is malformed');
      cache.set(problemId, { at: now(), tests });
      return tests;
    },
  };
}

export type HiddenTestsLoader = ReturnType<typeof createHiddenTestsLoader>;
