export type Language = 'python' | 'javascript' | 'typescript' | 'cpp' | 'rust';

export const LANGUAGE_META: Record<Language, { label: string; file: string; indent: number }> = {
  python: { label: 'Python 3', file: 'main.py', indent: 4 },
  javascript: { label: 'JavaScript', file: 'main.js', indent: 2 },
  typescript: { label: 'TypeScript', file: 'main.ts', indent: 2 },
  cpp: { label: 'C++17', file: 'main.cpp', indent: 4 },
  rust: { label: 'Rust', file: 'main.rs', indent: 4 },
};

/**
 * stdio: the program reads standard input and prints the answer (online-judge style).
 * function: the program defines `entryFunction`; the harness feeds it JSON arguments.
 */
export type ProblemMode = 'stdio' | 'function';

/**
 * How a program's output is compared with the expected output. See src/judge/engine/compare.ts.
 * When a problem sets none: stdio problems use `tokens`, function problems use `json`.
 */
export type ComparePolicy =
  | { kind: 'tokens' }
  | { kind: 'lines' }
  | { kind: 'float'; absEps?: number; relEps?: number }
  | { kind: 'json'; absEps?: number; relEps?: number };
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface TestCase {
  input: string;
  output: string;
  /** Shown in the statement as an example. */
  example?: boolean;
  name?: string;
}

export interface JudgeProblem {
  id: string;
  code: string;
  title: string;
  difficulty: Difficulty;
  tags: string[];
  timeLimitMs: number;
  memoryMb: number;
  statement: string;
  inputSpec: string;
  outputSpec: string;
  hint: string;
  mode: ProblemMode;
  /** Output comparison rule. Leave unset for the default of the problem's mode. */
  compare?: ComparePolicy;
  entryFunction?: string;
  languages: Language[];
  starters: Partial<Record<Language, string>>;
  tests: TestCase[];
  /**
   * The published version this came from, when it came from the problem catalog (the database). Absent for the built-in
   * problems in src/judge/data/problems.ts, which are only a fallback.
   */
  version?: number;
}

export type RawKind = 'ok' | 'runtime' | 'compile' | 'timeout' | 'memory' | 'unavailable';

/** One error or warning with the place it points to. Lines and columns start at 1. */
export interface Diagnostic {
  severity: 'error' | 'warning';
  /** For example SyntaxError, ZeroDivisionError, TS2322 or E0425. */
  name: string;
  message: string;
  file: string;
  line: number;
  column: number;
  /** Where the highlighted part ends on the same line (exclusive), when known. */
  endColumn?: number;
}

/** A piece of program output, in the order it was written. fd 1 is stdout, fd 2 is stderr. */
export interface StreamChunk {
  fd: 1 | 2;
  text: string;
}

export interface RawResult {
  kind: RawKind;
  stdout: string;
  /** Short one-line summary, used in verdict messages. */
  error?: string;
  timeMs: number;
  /** Everything the program printed, stdout and stderr interleaved, as a terminal would show it. */
  stream?: StreamChunk[];
  diagnostics?: Diagnostic[];
  exitCode?: number;
}

export type Verdict =
  | 'accepted'
  | 'wrong_answer'
  | 'runtime_error'
  | 'compile_error'
  | 'time_limit'
  | 'memory_limit'
  | 'unavailable';

export interface TestOutcome {
  index: number;
  input: string;
  expected: string;
  actual: string;
  passed: boolean;
  timeMs: number;
  error?: string;
  hidden: boolean;
  stream?: StreamChunk[];
  diagnostics?: Diagnostic[];
  exitCode?: number;
}

export interface JudgeReport {
  verdict: Verdict;
  message: string;
  outcomes: TestOutcome[];
  passed: number;
  total: number;
  maxTimeMs: number;
  /** Raw stdout of the last run, used by the custom-input runner. */
  lastStdout?: string;
  /** Where the first error points, for marking the editor. */
  diagnostics?: Diagnostic[];
}
