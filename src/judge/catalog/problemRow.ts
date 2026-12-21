import type { ComparePolicy, Difficulty, JudgeProblem, Language, ProblemMode, TestCase } from '../types';

/** What a problem's id may look like. The same rule as the database. */
export const PROBLEM_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

const LANGUAGES: readonly Language[] = ['python', 'javascript', 'typescript', 'cpp', 'rust'];
const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];
const MODES: readonly ProblemMode[] = ['stdio', 'function'];

export type ParsedProblem = { ok: true; problem: JudgeProblem } | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const eps = (v: unknown) => v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= 0);

function parseCompare(v: unknown): { ok: true; value: ComparePolicy | undefined } | { ok: false; error: string } {
  if (v === null || v === undefined) return { ok: true, value: undefined };
  if (!isObject(v)) return { ok: false, error: 'compare must be an object' };
  switch (v.kind) {
    case 'tokens':
    case 'lines':
      return { ok: true, value: { kind: v.kind } };
    case 'float':
    case 'json':
      if (!eps(v.absEps) || !eps(v.relEps)) return { ok: false, error: 'compare tolerances must be non-negative numbers' };
      return { ok: true, value: { kind: v.kind, ...(v.absEps !== undefined ? { absEps: v.absEps as number } : {}), ...(v.relEps !== undefined ? { relEps: v.relEps as number } : {}) } };
    default:
      return { ok: false, error: `unknown compare kind ${JSON.stringify(v.kind)}` };
  }
}

function parseTests(v: unknown): { ok: true; value: TestCase[] } | { ok: false; error: string } {
  if (!Array.isArray(v)) return { ok: false, error: 'public_tests must be an array' };
  const out: TestCase[] = [];
  for (const [i, t] of v.entries()) {
    if (!isObject(t) || typeof t.input !== 'string' || typeof t.output !== 'string') return { ok: false, error: `public test ${i} needs a string input and output` };
    if (t.example !== undefined && typeof t.example !== 'boolean') return { ok: false, error: `public test ${i}: example must be true or false` };
    if (t.name !== undefined && typeof t.name !== 'string') return { ok: false, error: `public test ${i}: name must be text` };
    out.push({ input: t.input, output: t.output, ...(t.example !== undefined ? { example: t.example } : {}), ...(t.name !== undefined ? { name: t.name } : {}) });
  }
  return { ok: true, value: out };
}

/**
 * Turns one row of the published_problems view into a JudgeProblem. Strict on purpose: a row that is not exactly right
 * is refused with a reason, never patched up, because this decides what people are judged against.
 */
export function parseProblemRow(row: unknown): ParsedProblem {
  const bad = (error: string): ParsedProblem => ({ ok: false, error });
  if (!isObject(row)) return bad('row is not an object');

  const { id, code, version, title, difficulty, tags, time_limit_ms, memory_mb, statement, input_spec, output_spec, hint, mode, entry_function, languages, starters, public_tests } = row;
  if (typeof id !== 'string' || !PROBLEM_ID.test(id)) return bad('invalid id');
  if (typeof code !== 'string' || code.length < 1 || code.length > 24) return bad(`${id}: invalid code`);
  if (!isInt(version, 1, 1_000_000)) return bad(`${id}: invalid version`);
  if (typeof title !== 'string' || !title.trim()) return bad(`${id}: title is required`);
  if (!DIFFICULTIES.includes(difficulty as Difficulty)) return bad(`${id}: invalid difficulty`);
  if (!isStringArray(tags)) return bad(`${id}: tags must be a list of text`);
  if (!isInt(time_limit_ms, 100, 20_000)) return bad(`${id}: invalid time limit`);
  if (!isInt(memory_mb, 1, 1024)) return bad(`${id}: invalid memory limit`);
  if (typeof statement !== 'string' || !statement.trim()) return bad(`${id}: statement is required`);
  if (typeof input_spec !== 'string' || typeof output_spec !== 'string') return bad(`${id}: input and output descriptions are required`);
  if (hint !== null && hint !== undefined && typeof hint !== 'string') return bad(`${id}: hint must be text`);
  if (!MODES.includes(mode as ProblemMode)) return bad(`${id}: invalid mode`);
  if (entry_function !== null && entry_function !== undefined && typeof entry_function !== 'string') return bad(`${id}: entry function must be text`);
  if (mode === 'function' && (typeof entry_function !== 'string' || !entry_function)) return bad(`${id}: a function problem needs an entry function`);

  if (!isStringArray(languages) || languages.length === 0 || !languages.every((l) => LANGUAGES.includes(l as Language))) return bad(`${id}: invalid languages`);
  if (new Set(languages).size !== languages.length) return bad(`${id}: a language is listed twice`);

  if (!isObject(starters)) return bad(`${id}: starters must be an object`);
  const starterOut: Partial<Record<Language, string>> = {};
  for (const [lang, text] of Object.entries(starters)) {
    if (!LANGUAGES.includes(lang as Language) || typeof text !== 'string') return bad(`${id}: invalid starter code for ${lang}`);
    starterOut[lang as Language] = text;
  }

  const compare = parseCompare(row.compare);
  if (!compare.ok) return bad(`${id}: ${compare.error}`);
  const tests = parseTests(public_tests);
  if (!tests.ok) return bad(`${id}: ${tests.error}`);

  return {
    ok: true,
    problem: {
      id,
      code,
      title,
      difficulty: difficulty as Difficulty,
      tags,
      timeLimitMs: time_limit_ms,
      memoryMb: memory_mb,
      statement,
      inputSpec: input_spec,
      outputSpec: output_spec,
      hint: typeof hint === 'string' ? hint : '',
      mode: mode as ProblemMode,
      ...(compare.value ? { compare: compare.value } : {}),
      ...(typeof entry_function === 'string' ? { entryFunction: entry_function } : {}),
      languages: languages as Language[],
      starters: starterOut,
      tests: tests.value,
      version,
    },
  };
}
