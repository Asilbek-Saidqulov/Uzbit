import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getProblem, PROBLEMS } from '../../src/judge/data/problems.ts';
// Hidden tests are loaded from the private Supabase table at runtime.
import {
  checkSubmitRequest,
  cpuSecondsFor,
  DEFAULT_LANGUAGE_IDS,
  judgeOnServer,
  languageIdFor,
  MAX_CODE_CHARS,
  MAX_TESTS,
  programFor,
  type Judge0Job,
  type RunBatch,
} from '../../src/judge/engine/serverJudge.ts';
import type { JudgeProblem, Language, TestCase } from '../../src/judge/types.ts';

/* ---------- Judge0-shaped results ---------- */

const ok = (stdout: string) => ({ status: { id: 3, description: 'Accepted' }, stdout, stderr: '', compile_output: '', time: '0.01', exit_code: 0 });
const rt = (stderr: string) => ({ status: { id: 11, description: 'Runtime Error (NZEC)' }, stdout: '', stderr, compile_output: '', time: '0.01', exit_code: 1 });
const tle = () => ({ status: { id: 5, description: 'Time Limit Exceeded' }, stdout: '', stderr: '', compile_output: '', time: '2.0', exit_code: 124 });
const cerr = (text: string) => ({ status: { id: 6, description: 'Compilation Error' }, stdout: '', stderr: '', compile_output: text, time: '0', exit_code: 1 });
const broken = () => ({ status: { id: 13, description: 'Internal Error' }, stdout: '', stderr: '', compile_output: '', time: '0', exit_code: 0 });

const fake = (results: unknown[] | null): RunBatch => async () => results;

const stub: JudgeProblem = { ...(getProblem('ab-sum') as JudgeProblem), tests: [] };
const SECRET = 'the-hidden-expected-answer-7f3a';
const tests: TestCase[] = [
  { input: '1 2', output: '3', example: true },
  { input: '4 5', output: '9' },
  { input: '6 7', output: SECRET },
];
const run = (results: unknown[] | null, language: Language = 'python') =>
  judgeOnServer({ problem: stub, tests, code: 'print(1)', language, languageId: 92, runBatch: fake(results) });

/* ---------- verdicts (fake judge) ---------- */

test('every test passing is accepted', async () => {
  const r = await run([ok('3'), ok('9'), ok(SECRET)]);
  assert.deepEqual({ verdict: r.verdict, message: r.message, passed: r.passed, total: r.total }, { verdict: 'accepted', message: 'All tests passed.', passed: 3, total: 3 });
});

/* ---------- per-test results, kept for reproducibility (migration 0015) ---------- */

test('every test gets an outcome, including the ones after the first failure', async () => {
  const r = await run([ok('3'), ok('wrong'), ok(SECRET)]); // test 1 passes, 2 fails, 3 would pass
  assert.equal(r.verdict, 'wrong_answer');
  assert.equal(r.passed, 1, 'the verdict and "passed" are unchanged: first failure decides');
  assert.deepEqual(r.tests?.map((t) => [t.n, t.verdict]), [[1, 'accepted'], [2, 'wrong_answer'], [3, 'accepted']]);
});

test('outcomes say whether a test is an example or hidden, and never carry test data', async () => {
  const r = await run([ok('3'), ok('9'), ok(SECRET)]);
  assert.deepEqual(r.tests?.map((t) => t.hidden), tests.map((t) => !t.example));
  const text = JSON.stringify(r.tests);
  for (const t of tests) {
    assert.ok(!text.includes(t.output) || t.output.length < 3, 'an expected output leaked');
  }
  assert.ok(!text.includes(SECRET));
  assert.deepEqual(Object.keys(r.tests![0]).sort(), ['hidden', 'n', 'timeMs', 'verdict']);
});

test('the limits that were applied are reported with the result', async () => {
  const r = await run([ok('3'), ok('9'), ok(SECRET)]);
  assert.deepEqual(Object.keys(r.limits!).sort(), ['cpuSeconds', 'memoryKb', 'timeMs', 'wallSeconds']);
  assert.ok(r.limits!.cpuSeconds >= r.limits!.timeMs / 1000, 'the CPU limit is at least the time limit');
  assert.equal(r.limits!.memoryKb, (stub.memoryMb ?? 64) * 1024);
});

test('a time-limit failure on a later test is still decided by order, with every time recorded', async () => {
  const slow = { ...ok('9'), time: '9.5' };
  const r = await run([ok('3'), slow, { ...ok(SECRET), time: '0.01' }]);
  assert.equal(r.verdict, 'time_limit');
  assert.deepEqual(r.tests?.map((t) => t.verdict), ['accepted', 'time_limit', 'accepted']);
  assert.equal(r.tests?.[1].timeMs, 9500);
});

test('an unavailable result carries no per-test outcomes', async () => {
  const r = await judgeOnServer({ problem: stub, tests, code: 'x', language: 'python', languageId: 92, runBatch: async () => null });
  assert.equal(r.verdict, 'unavailable');
  assert.equal(r.tests, undefined);
});

test('the first failing test decides, and its position is reported', async () => {
  const r = await run([ok('3'), ok('wrong'), ok('also wrong')]);
  assert.equal(r.verdict, 'wrong_answer');
  assert.equal(r.message, 'Wrong answer on test 2 of 3.');
  assert.equal(r.passed, 1);
});

test('a hidden test never reveals its expected output or its input', async () => {
  const r = await run([ok('3'), ok('9'), ok('nope')]);
  assert.equal(r.verdict, 'wrong_answer');
  assert.ok(!JSON.stringify(r).includes(SECRET));
  assert.ok(!JSON.stringify(r).includes('6 7'));
});

test('compile errors, time limits and runtime errors map to their verdicts', async () => {
  const c = await run([cerr("main.cpp:3:5: error: expected ';'"), ok('9'), ok(SECRET)], 'cpp');
  assert.equal(c.verdict, 'compile_error');
  assert.match(c.message, /expected/);

  const t = await run([ok('3'), tle(), ok(SECRET)]);
  assert.equal(t.verdict, 'time_limit');
  assert.match(t.message, /test 2/);
});

test('a runtime error shows its text on an example test but not on a hidden one', async () => {
  const onExample = await run([rt('ValueError: bad input'), ok('9'), ok(SECRET)]);
  assert.equal(onExample.verdict, 'runtime_error');
  assert.match(onExample.message, /ValueError/);

  const onHidden = await run([ok('3'), rt('ValueError: invalid literal for int(): 4 5'), ok(SECRET)]);
  assert.equal(onHidden.verdict, 'runtime_error');
  assert.equal(onHidden.message, 'Runtime error on test 2.');
  assert.ok(!onHidden.message.includes('4 5'));
});

test('a judge that fails says nothing about the code: unavailable, never a verdict', async () => {
  assert.equal((await run(null)).verdict, 'unavailable');
  assert.equal((await run([ok('3')])).verdict, 'unavailable', 'too few results');
  assert.equal((await run([ok('3'), broken(), ok(SECRET)])).verdict, 'unavailable', 'judge internal error');
  const threw = await judgeOnServer({ problem: stub, tests, code: 'x', language: 'python', languageId: 92, runBatch: async () => { throw new Error('network'); } });
  assert.equal(threw.verdict, 'unavailable');
});

test('too many tests, or none, are handled', async () => {
  const many = Array.from({ length: MAX_TESTS + 1 }, (_, i) => ({ input: String(i), output: String(i) }));
  const r = await judgeOnServer({ problem: stub, tests: many, code: 'x', language: 'python', languageId: 92, runBatch: fake([]) });
  assert.equal(r.verdict, 'unavailable');
  // Nothing was checked, so nothing can be accepted: a submission is never "solved" against zero tests.
  let ran = false;
  const none = await judgeOnServer({ problem: stub, tests: [], code: 'x', language: 'python', languageId: 92, runBatch: async () => { ran = true; return []; } });
  assert.equal(none.verdict, 'unavailable');
  assert.equal(ran, false);
});

test('the jobs sent to the judge carry the program, the input and a CPU limit', async () => {
  let seen: Judge0Job[] = [];
  await judgeOnServer({ problem: stub, tests, code: 'print(1)', language: 'python', languageId: 92, runBatch: async (jobs) => { seen = jobs; return [ok('3'), ok('9'), ok(SECRET)]; } });
  assert.equal(seen.length, 3);
  assert.deepEqual(seen.map((j) => j.stdin), ['1 2', '4 5', '6 7']);
  assert.ok(seen.every((j) => j.language_id === 92 && j.cpu_time_limit >= 2 && j.source_code === 'print(1)'));
});

test('language ids and CPU limits', () => {
  assert.equal(languageIdFor('python'), DEFAULT_LANGUAGE_IDS.python);
  assert.equal(languageIdFor('python', { python: 71 }), 71);
  assert.equal(languageIdFor('typescript'), undefined);
  assert.equal(cpuSecondsFor(1000), 2);
  assert.equal(cpuSecondsFor(100), 2);
  assert.equal(cpuSecondsFor(3000), 4.5);
  assert.equal(cpuSecondsFor(60_000), 15);
});

/* ---------- the request ---------- */

test('a valid request finds its problem', async () => {
  const r = await checkSubmitRequest({ problemId: 'ab-sum', language: 'cpp', code: 'int main(){}' }, getProblem);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.problem.id, 'ab-sum');
});

test('bad requests are refused with the right reason', async () => {
  const code = 'x = 1';
  const cases: [unknown, string][] = [
    [null, 'bad_request'],
    [[], 'bad_request'],
    [{ language: 'python', code }, 'bad_request'],
    [{ problemId: 'nope', language: 'python', code }, 'bad_request'],
    [{ problemId: 'ab-sum', code }, 'bad_request'],
    [{ problemId: 'py-beg-fib', language: 'javascript', code }, 'bad_request'],
    [{ problemId: 'ab-sum', language: 'python', code: '   ' }, 'bad_request'],
    [{ problemId: 'ab-sum', language: 'python', code: 'x'.repeat(MAX_CODE_CHARS + 1) }, 'bad_request'],
    [{ problemId: 'ab-sum', language: 'python', code: 123 }, 'bad_request'],
    [{ problemId: 'ab-sum', language: 'typescript', code }, 'unsupported_language'],
  ];
  for (const [body, error] of cases) {
    const r = await checkSubmitRequest(body, getProblem);
    assert.equal(r.ok, false, JSON.stringify(body)?.slice(0, 60));
    if (!r.ok) assert.equal(r.error, error, JSON.stringify(body)?.slice(0, 60));
  }
});

/* ---------- real programs, run locally in place of Judge0 ---------- */

interface Finished { code: number | null; stdout: string; stderr: string; timedOut: boolean }

function runProcess(command: string, args: string[], input: string, timeoutMs: number): Promise<Finished> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut }); });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

const pythonAvailable = spawnSync('python3', ['--version']).status === 0;

/** Stands in for Judge0: runs each job with Node (the JavaScript id) or python3, all jobs at once. */
const localJudge: RunBatch = async (jobs) =>
  Promise.all(
    jobs.map(async (job) => {
      const js = job.language_id === DEFAULT_LANGUAGE_IDS.javascript;
      const dir = mkdtempSync(join(tmpdir(), 'uzbit-judge-'));
      try {
        const file = join(dir, js ? 'main.js' : 'main.py');
        writeFileSync(file, job.source_code);
        const r = await runProcess(js ? process.execPath : 'python3', [file], job.stdin, job.cpu_time_limit * 1000 + 3000);
        const base = { stdout: r.stdout, stderr: r.stderr, compile_output: '', time: '0.05', exit_code: r.code ?? 1 };
        if (r.timedOut) return { ...base, status: { id: 5, description: 'Time Limit Exceeded' } };
        if (r.code !== 0) return { ...base, status: { id: 11, description: 'Runtime Error (NZEC)' } };
        return { ...base, status: { id: 3, description: 'Accepted' } };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    })
  );

test('the JavaScript helpers behave like the browser sandbox', async () => {
  const problem = getProblem('ab-sum') as JudgeProblem;
  const program = programFor(problem, "print({ a: 1 }, 'x', undefined);\nconsole.log([1, 2]);\nprint(input(), '|', input());\nprint(readAll().length);", 'javascript');
  const [r] = (await localJudge([{ source_code: program, language_id: DEFAULT_LANGUAGE_IDS.javascript, stdin: 'one\r\ntwo\n', cpu_time_limit: 2 }])) as { stdout: string }[];
  assert.equal(r.stdout, '{"a":1} x undefined\n[1,2]\none | two\n9\n');
});

test('input() past the end of the input is an error, as in the browser', async () => {
  const problem = getProblem('ab-sum') as JudgeProblem;
  const program = programFor(problem, 'input(); input();', 'javascript');
  const [r] = (await localJudge([{ source_code: program, language_id: DEFAULT_LANGUAGE_IDS.javascript, stdin: 'only one line\n', cpu_time_limit: 2 }])) as { status: { id: number }; stderr: string }[];
  assert.equal(r.status.id, 11);
  assert.match(r.stderr, /no more lines/);
});

const REFERENCE: Record<string, { language: 'javascript' | 'python'; code: string }> = {
  'ab-sum': { language: 'javascript', code: "const [a, b] = input().split(' ').map(Number);\nprint(a + b);" },
  'sum-n': { language: 'javascript', code: "input();\nprint(input().split(' ').map(Number).reduce((s, x) => s + x, 0));" },
  'reverse-str': { language: 'javascript', code: "print(input().split('').reverse().join(''));" },
  'max-subarray': { language: 'javascript', code: "input();\nconst a = input().split(' ').map(Number);\nlet best = a[0], cur = a[0];\nfor (let i = 1; i < a.length; i++) { cur = Math.max(a[i], cur + a[i]); best = Math.max(best, cur); }\nprint(best);" },
  'binary-search': { language: 'javascript', code: "input();\nconst a = input().split(' ').map(Number);\nprint(a.indexOf(Number(input())));" },
  gcd: { language: 'javascript', code: "let [a, b] = input().split(' ').map(Number);\nwhile (b) { [a, b] = [b, a % b]; }\nprint(a);" },
  popcount: { language: 'javascript', code: 'let n = Number(input());\nlet c = 0;\nwhile (n > 0) { c += n % 2; n = Math.floor(n / 2); }\nprint(c);' },
  'js-beg-pythagoras': { language: 'javascript', code: 'function euclideanDistance(x1, y1, x2, y2) { return Math.round(Math.hypot(x2 - x1, y2 - y1) * 100) / 100; }' },
  'js-int-matrix': { language: 'javascript', code: 'function invertMatrix2x2(m) { const [[a, b], [c, d]] = m; const det = a * d - b * c; if (det === 0) return null; const r = (v) => Math.round(v * 100) / 100; return [[r(d / det), r(-b / det)], [r(-c / det), r(a / det)]]; }' },
  'js-adv-convex-hull': { language: 'javascript', code: 'function checkOrientation(A, B, C) { return Math.sign((B[0] - A[0]) * (C[1] - B[1]) - (B[1] - A[1]) * (C[0] - B[0])); }' },
  'js-mast-bezier': { language: 'javascript', code: 'function bezierPoint(p0, p1, p2, p3, t) { const u = 1 - t; return [0, 1].map((i) => u * u * u * p0[i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t * t * t * p3[i]); }' },
  'py-beg-fib': { language: 'python', code: 'def fibonacci(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n' },
  'py-int-primes': { language: 'python', code: 'def count_primes(limit):\n    if limit < 3:\n        return 0\n    sieve = [True] * limit\n    sieve[0] = sieve[1] = False\n    for i in range(2, int(limit ** 0.5) + 1):\n        if sieve[i]:\n            for j in range(i * i, limit, i):\n                sieve[j] = False\n    return sum(sieve)\n' },
  'py-adv-binary-search': { language: 'python', code: 'def search(nums, target):\n    return nums.index(target) if target in nums else -1\n' },
  'py-mast-simpson': { language: 'python', code: 'def integrate_polynomial(coeffs, a, b, n=50):\n    f = lambda x: sum(c * x ** (len(coeffs) - 1 - i) for i, c in enumerate(coeffs))\n    h = (b - a) / n\n    s = f(a) + f(b)\n    for i in range(1, n):\n        s += (4 if i % 2 else 2) * f(a + i * h)\n    return s * h / 3\n' },
};

const fullTests = (p: JudgeProblem): TestCase[] => [...p.tests];
const judgeLocally = (p: JudgeProblem, language: Language, code: string) =>
  judgeOnServer({ problem: p, tests: fullTests(p), code, language, languageId: DEFAULT_LANGUAGE_IDS[language as 'python' | 'javascript'], runBatch: localJudge });

test('there is a reference solution for every problem', () => {
  assert.deepEqual(Object.keys(REFERENCE).sort(), PROBLEMS.map((p) => p.id).sort());
});

for (const problem of PROBLEMS) {
  const ref = REFERENCE[problem.id];
  const skip = ref.language === 'python' && !pythonAvailable ? 'python3 is not installed' : false;

  test(`${problem.id}: a correct solution passes every public example test`, { skip }, async () => {
    const r = await judgeLocally(problem, ref.language, ref.code);
    assert.equal(r.verdict, 'accepted', `${r.message}`);
    assert.equal(r.passed, fullTests(problem).length);
  });

  test(`${problem.id}: a solution that only knows the examples is accepted when only examples are run`, { skip }, async () => {
    const examples = problem.tests.filter((t) => t.example);
    let code: string;
    if (ref.language === 'javascript') {
      const table = Object.fromEntries(examples.map((t) => [t.input, t.output]));
      code = problem.mode === 'function'
        ? `const TABLE = ${JSON.stringify(table)};\nfunction ${problem.entryFunction}() { const out = TABLE[readAll().trim()]; return out === undefined ? -12345 : JSON.parse(out); }`
        : `const TABLE = ${JSON.stringify(table)};\nconst out = TABLE[readAll().trim()];\nprint(out === undefined ? '-12345' : out);`;
    } else {
      const table = Object.fromEntries(examples.map((t) => [t.input, JSON.parse(t.output)]));
      code = `import json\nTABLE = json.loads(${JSON.stringify(JSON.stringify(table))})\ndef ${problem.entryFunction}(*args):\n    return TABLE.get(json.dumps(list(args), separators=(',', ':')), -12345)\n`;
    }
    const r = await judgeLocally(problem, ref.language, code);
    assert.equal(r.verdict, 'accepted', r.message);
    assert.equal(r.passed, examples.length);
  });
}

test('a program that never finishes is a time limit, not a hang', { skip: false }, async () => {
  const problem = getProblem('ab-sum') as JudgeProblem;
  const slow = { ...problem, timeLimitMs: 200 };
  const r = await judgeOnServer({
    problem: slow,
    tests: [{ input: '1 2', output: '3', example: true }],
    code: 'while (true) {}',
    language: 'javascript',
    languageId: DEFAULT_LANGUAGE_IDS.javascript,
    runBatch: async (jobs) => localJudge(jobs.map((j) => ({ ...j, cpu_time_limit: 0.3 }))),
  });
  assert.equal(r.verdict, 'time_limit');
});

/* ---------- the strict comparator is what the server judge actually uses ---------- */

test('server judge: a near-miss integer is wrong, not accepted', async () => {
  const big: TestCase[] = [{ input: '1 1', output: '1000000000000000000' }];
  const judge = (stdout: string) =>
    judgeOnServer({ problem: stub, tests: big, code: 'x', language: 'python', languageId: 92, runBatch: fake([ok(stdout)]) });
  assert.equal((await judge('1000000000000000000')).verdict, 'accepted');
  assert.equal((await judge('1000000000000000001')).verdict, 'wrong_answer');
  assert.equal((await judge('1000000000000000000.0')).verdict, 'wrong_answer');
});

test('server judge: a problem that sets a float policy gets its tolerance', async () => {
  const floaty: JudgeProblem = { ...stub, compare: { kind: 'float', absEps: 1e-4 } };
  const t: TestCase[] = [{ input: '', output: '3.14159' }];
  const judge = (stdout: string) =>
    judgeOnServer({ problem: floaty, tests: t, code: 'x', language: 'python', languageId: 92, runBatch: fake([ok(stdout)]) });
  assert.equal((await judge('3.14160')).verdict, 'accepted');
  assert.equal((await judge('3.15')).verdict, 'wrong_answer');
});
