/**
 * Judging a submission on the server. No network and no database in this file: the code that runs a batch of
 * programs is passed in (`runBatch`), so everything here can be tested with a fake judge.
 *
 * The server (api/submit.ts) is the only place a rated verdict is produced. It runs the learner's program on Judge0
 * against the example tests plus the hidden tests, which never reach the browser.
 */
import { outputsMatch, defaultPolicy } from './compare';
import { buildProgram } from './harness';
import { mapJudge0 } from './judge0';
import type { JudgeProblem, Language, TestCase, Verdict } from '../types';

/** Languages a rated submission can use. TypeScript runs in the browser only, so it cannot be rated yet. */
export const SERVER_LANGUAGES: readonly Language[] = ['python', 'javascript', 'cpp', 'rust'];

/** One Judge0 batch holds at most 20 programs, and a problem never has more tests than that. */
export const MAX_TESTS = 20;
export const MAX_CODE_CHARS = 50_000;

/**
 * Judge0 language ids. C++ (GCC 9.2) and Rust (1.40) match what the existing proxy already allows.
 * Python 3.11 and Node 18 are the newer ids; if your Judge0 does not have them, set the environment variables in
 * SERVER_JUDGE.md to ids from your own /languages list.
 */
export const DEFAULT_LANGUAGE_IDS: Readonly<Record<'python' | 'javascript' | 'cpp' | 'rust', number>> = {
  python: 92,
  javascript: 93,
  cpp: 54,
  rust: 73,
};

export function languageIdFor(language: Language, overrides: Partial<Record<string, number>> = {}): number | undefined {
  if (language !== 'python' && language !== 'javascript' && language !== 'cpp' && language !== 'rust') return undefined;
  return overrides[language] ?? DEFAULT_LANGUAGE_IDS[language];
}

/** Per-language time multipliers applied to the declared timeLimitMs.
 * Shared Judge0 is slower for interpreted languages; these keep the declared limit meaningful.
 * C++/Rust ×1, JS ×2, Python ×3. TypeScript is browser-only for now. */
export const LANGUAGE_TIME_MULTIPLIER: Readonly<Record<Exclude<Language, 'typescript'>, number>> = {
  cpp: 1,
  rust: 1,
  javascript: 2,
  python: 3,
};

/** Effective time limit for a language, in ms. */
export function effectiveTimeLimitMs(timeLimitMs: number, language: Language): number {
  const mult = language === 'typescript' ? 2 : LANGUAGE_TIME_MULTIPLIER[language as keyof typeof LANGUAGE_TIME_MULTIPLIER] ?? 1;
  return Math.round(timeLimitMs * mult);
}

/** CPU time (seconds) Judge0 may give one run: a little headroom over the effective limit, clamped. */
export const cpuSecondsFor = (timeLimitMs: number, language: Language = 'cpp'): number => {
  const effective = effectiveTimeLimitMs(timeLimitMs, language);
  return Math.min(15, Math.max(2, (effective / 1000) * 1.5));
};

/**
 * The browser runs JavaScript with print(), input() and readAll() provided for you. Node has none of them,
 * so the server defines the same three around the learner's code, with the same behaviour as the browser sandbox
 * (src/judge/engine/worker.js): input() returns the next line and fails when there are none, readAll() returns all of stdin,
 * and print() writes its arguments separated by spaces, formatting objects as JSON.
 */
export function nodeProgram(code: string): string {
  return `const __stdin = require('fs').readFileSync(0, 'utf8');
const __lines = __stdin.split('\\n').map((l) => l.replace(/\\r$/, ''));
if (__lines.length && __lines[__lines.length - 1] === '') __lines.pop();
let __cursor = 0;
const __format = (v) => {
  if (typeof v === 'string') return v;
  if (v === undefined) return 'undefined';
  if (typeof v === 'object' && v !== null) {
    try { return JSON.stringify(v); } catch (e) { return String(v); }
  }
  return String(v);
};
const __print = (...args) => { process.stdout.write(args.map(__format).join(' ') + '\\n'); };
const __warn = (...args) => { process.stderr.write(args.map(__format).join(' ') + '\\n'); };
const __input = () => {
  if (__cursor >= __lines.length) throw new Error('input(): no more lines on standard input');
  return __lines[__cursor++];
};
const __readAll = () => __stdin;
(function (console, print, input, readAll) {
${code}
})({ log: __print, info: __print, debug: __print, warn: __warn, error: __warn }, __print, __input, __readAll);
`;
}

/** The exact program sent to Judge0: the learner's code, plus the harness for function problems, plus Node's helpers. */
export function programFor(problem: JudgeProblem, code: string, language: Language): string {
  const program = buildProgram(problem, code, language);
  return language === 'javascript' ? nodeProgram(program) : program;
}

/** One program for the judge to run. */
export interface Judge0Job {
  source_code: string;
  language_id: number;
  stdin: string;
  cpu_time_limit: number;
  wall_time_limit?: number;
  memory_limit?: number;
}

/** Runs the jobs and returns one Judge0-shaped result per job, in order. Null if the judge could not be reached. */
export type RunBatch = (jobs: Judge0Job[]) => Promise<unknown[] | null>;

/** What happened on one test. Never carries the test's input, its expected output or the program's output. */
export interface TestOutcome {
  /** Position, starting at 1. */
  n: number;
  /** True for a hidden test, false for an example. */
  hidden: boolean;
  verdict: Verdict;
  timeMs: number;
}

/** The limits one judging actually applied, kept with the result so it can be explained later. */
export interface AppliedLimits {
  /** The time limit a run is judged against: the declared limit times the language multiplier. */
  timeMs: number;
  cpuSeconds: number;
  wallSeconds: number;
  memoryKb: number;
}

export interface ServerResult {
  verdict: Verdict;
  message: string;
  passed: number;
  total: number;
  maxTimeMs: number;
  /** One entry per test, including tests after the first failure. Empty when nothing could be judged. */
  tests?: TestOutcome[];
  limits?: AppliedLimits;
  /**
   * Only on an "unavailable" result: true when the cause was the judge (unreachable, busy, or failing inside), so trying
   * the same submission again later can succeed. False or absent when it cannot (no tests, too many tests).
   */
  retryable?: boolean;
}

const firstLines = (text: string | undefined, n = 3) => (text ?? '').split('\n').slice(0, n).join('\n').trim();

/**
 * Judges one submission against `tests`. Hidden test data is never put in the result: messages name the test's
 * position and nothing else. Tests are read in order and the first one that fails decides the verdict.
 */
export async function judgeOnServer(options: {
  problem: JudgeProblem;
  tests: readonly TestCase[];
  code: string;
  language: Language;
  languageId: number;
  runBatch: RunBatch;
}): Promise<ServerResult> {
  const { problem, tests, code, language, languageId, runBatch } = options;
  const total = tests.length;
  const unavailable = (message: string): ServerResult => ({ verdict: 'unavailable', message, passed: 0, total, maxTimeMs: 0 });

  // Never accept a submission that was not checked against anything.
  if (total === 0) return unavailable('This problem has no tests to judge against.');
  if (total > MAX_TESTS) return unavailable(`This problem has more than ${MAX_TESTS} tests.`);

  const program = programFor(problem, code, language);
  const effectiveMs = effectiveTimeLimitMs(problem.timeLimitMs, language);
  const cpu = cpuSecondsFor(problem.timeLimitMs, language);
  const wall = Math.min(30, cpu + 2); // wall-time headroom
  const memoryKb = (problem.memoryMb ?? 64) * 1024;
  const jobs: Judge0Job[] = tests.map((t) => ({
    source_code: program,
    language_id: languageId,
    stdin: t.input,
    cpu_time_limit: cpu,
    wall_time_limit: wall,
    memory_limit: memoryKb,
  }));

  const limits: AppliedLimits = { timeMs: effectiveMs, cpuSeconds: cpu, wallSeconds: wall, memoryKb };

  let results: unknown[] | null;
  try {
    results = await runBatch(jobs);
  } catch {
    results = null;
  }
  if (!results || results.length !== total) return { ...unavailable('The judge service could not be reached. Try again in a moment.'), limits, retryable: true };

  /** The verdict for one test and the message that goes with it. Hidden tests never explain themselves beyond their position. */
  const classify = (i: number): { verdict: Verdict; message: string; timeMs: number } => {
    const raw = mapJudge0(results![i], language);
    const position = i + 1;
    const hidden = !tests[i].example;
    const at = (verdict: Verdict, message: string) => ({ verdict, message, timeMs: raw.timeMs });
    if (raw.kind === 'unavailable') return at('unavailable', raw.error || 'The judge service failed. Try again in a moment.');
    if (raw.kind === 'compile') return at('compile_error', firstLines(raw.error) || 'Compilation failed.');
    if (raw.kind === 'timeout' || (raw.kind === 'ok' && raw.timeMs > effectiveMs)) {
      return at('time_limit', `Time limit exceeded on test ${position} (limit ${effectiveMs} ms for ${language}).`);
    }
    if (raw.kind === 'memory') return at('memory_limit', `Memory limit exceeded on test ${position} (limit ${problem.memoryMb ?? 64} MB).`);
    if (raw.kind === 'runtime') {
      // The error text of a hidden test can quote its input, so only an example's is shown.
      return at('runtime_error', hidden ? `Runtime error on test ${position}.` : `Runtime error on test ${position}: ${raw.error ?? 'unknown error'}`);
    }
    if (!outputsMatch(raw.stdout, tests[i].output, problem.compare ?? defaultPolicy(problem.mode))) return at('wrong_answer', `Wrong answer on test ${position} of ${total}.`);
    return at('accepted', '');
  };

  // Every test is classified (they all ran), so the full picture is kept; the verdict is still the first failure.
  const classified = tests.map((_, i) => classify(i));
  const outcomes: TestOutcome[] = classified.map((c, i) => ({ n: i + 1, hidden: !tests[i].example, verdict: c.verdict, timeMs: c.timeMs }));

  const firstBad = classified.findIndex((c) => c.verdict !== 'accepted');
  const upTo = firstBad === -1 ? total : firstBad + 1; // max time counts the tests up to and including the deciding one
  const maxTimeMs = classified.slice(0, upTo).reduce((m, c) => Math.max(m, c.timeMs), 0);

  if (firstBad === -1) return { verdict: 'accepted', message: 'All tests passed.', passed: total, total, maxTimeMs, tests: outcomes, limits };
  const bad = classified[firstBad];
  if (bad.verdict === 'unavailable') return { ...unavailable(bad.message), limits, retryable: true };
  return { verdict: bad.verdict, message: bad.message, passed: firstBad, total, maxTimeMs, tests: outcomes, limits };
}

/* ------------------------------------------------------------------ */
/* The request the endpoint accepts                                    */
/* ------------------------------------------------------------------ */

export interface SubmitRequest {
  problemId: string;
  language: Language;
  code: string;
}

export type SubmitCheck =
  | { ok: true; value: SubmitRequest; problem: JudgeProblem }
  | { ok: false; error: 'bad_request' | 'unsupported_language'; message: string };

/** Validates a parsed request body and finds the problem. Anything that is not exactly right is refused. */
export async function checkSubmitRequest(
  body: unknown,
  getProblem: (id: string) => JudgeProblem | undefined | Promise<JudgeProblem | undefined>
): Promise<SubmitCheck> {
  const bad = (message: string): SubmitCheck => ({ ok: false, error: 'bad_request', message });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('Body must be a JSON object.');
  const b = body as Record<string, unknown>;

  if (typeof b.problemId !== 'string') return bad('problemId is required.');
  const problem = await getProblem(b.problemId);
  if (!problem) return bad('Unknown problem.');

  if (typeof b.language !== 'string') return bad('language is required.');
  if (!problem.languages.includes(b.language as Language)) return bad('This problem does not accept that language.');
  const language = b.language as Language;
  if (!SERVER_LANGUAGES.includes(language)) {
    return { ok: false, error: 'unsupported_language', message: 'Rated submissions support Python, JavaScript, C++ and Rust. TypeScript can be run but not rated yet.' };
  }

  if (typeof b.code !== 'string' || b.code.trim().length === 0) return bad('code is required.');
  if (b.code.length > MAX_CODE_CHARS) return bad('code is too long.');

  return { ok: true, value: { problemId: problem.id, language, code: b.code }, problem };
}

/** How often one person may submit. A submission costs several runs on the judge, which is paid for per run. */
export const RATE_LIMITS: readonly { windowMs: number; max: number; label: string; retryAfterSeconds: number }[] = [
  { windowMs: 60_000, max: 8, label: 'a minute', retryAfterSeconds: 15 },
  { windowMs: 86_400_000, max: 200, label: 'a day', retryAfterSeconds: 3600 },
];
