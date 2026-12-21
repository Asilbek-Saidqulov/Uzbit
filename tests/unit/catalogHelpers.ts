import { PROBLEMS } from '../../src/judge/data/problems.ts';
import type { JudgeProblem } from '../../src/judge/types.ts';

/** A JudgeProblem as the published_problems view would return it. */
export function toRow(p: JudgeProblem, version = 1): Record<string, unknown> {
  return {
    id: p.id, code: p.code, version, title: p.title, difficulty: p.difficulty, tags: p.tags,
    time_limit_ms: p.timeLimitMs, memory_mb: p.memoryMb, statement: p.statement, input_spec: p.inputSpec,
    output_spec: p.outputSpec, hint: p.hint, mode: p.mode, compare: p.compare ?? null, entry_function: p.entryFunction ?? null,
    languages: p.languages, starters: p.starters, public_tests: p.tests, published_at: '2026-01-01T00:00:00Z',
  };
}

export const SAMPLE: JudgeProblem = PROBLEMS.find((p) => p.id === 'ab-sum')!;
export const FUNCTION_SAMPLE: JudgeProblem = PROBLEMS.find((p) => p.mode === 'function')!;
