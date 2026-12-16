export type RejudgeRequest =
  | { kind: 'attempt'; id: string; apply: boolean }
  | { kind: 'problem'; problemId: string; verdicts: string[] | null; apply: boolean }
  | { kind: 'error'; message: string };

const VERDICTS = ['accepted', 'wrong_answer', 'runtime_error', 'compile_error', 'time_limit', 'memory_limit', 'unavailable'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const REJUDGE_USAGE = `Usage:
  npm run rejudge -- --attempt <id>                       rejudge one submission
  npm run rejudge -- --problem <problem-id>               rejudge every finished submission of a problem
  npm run rejudge -- --problem <id> --verdicts accepted,wrong_answer     only those with these verdicts
Without --yes it only counts what it would rejudge. Add --yes to do it.`;

/** Reads the command line of `npm run rejudge`. Never guesses: anything unclear is an error. */
export function parseRejudgeArgs(argv: readonly string[]): RejudgeRequest {
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) return { kind: 'error', message: `Unexpected "${a}".` };
    const name = a.slice(2);
    if (name === 'yes') { flags.set(name, true); continue; }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) return { kind: 'error', message: `--${name} needs a value.` };
    flags.set(name, value);
    i++;
  }
  const known = new Set(['attempt', 'problem', 'verdicts', 'yes']);
  for (const k of flags.keys()) if (!known.has(k)) return { kind: 'error', message: `Unknown option --${k}.` };

  const apply = flags.get('yes') === true;
  const attempt = flags.get('attempt');
  const problem = flags.get('problem');
  if (attempt !== undefined && problem !== undefined) return { kind: 'error', message: 'Use --attempt or --problem, not both.' };
  if (attempt !== undefined) {
    if (flags.has('verdicts')) return { kind: 'error', message: '--verdicts only applies to --problem.' };
    if (typeof attempt !== 'string' || !UUID.test(attempt)) return { kind: 'error', message: '--attempt must be a submission id (a UUID).' };
    return { kind: 'attempt', id: attempt.toLowerCase(), apply };
  }
  if (problem !== undefined) {
    if (typeof problem !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(problem)) return { kind: 'error', message: '--problem must be a problem id such as ab-sum.' };
    let verdicts: string[] | null = null;
    const v = flags.get('verdicts');
    if (v !== undefined) {
      verdicts = String(v).split(',').map((x) => x.trim()).filter(Boolean);
      const bad = verdicts.find((x) => !VERDICTS.includes(x));
      if (bad || verdicts.length === 0) return { kind: 'error', message: `--verdicts must be a comma separated list of: ${VERDICTS.join(', ')}.` };
    }
    return { kind: 'problem', problemId: problem, verdicts, apply };
  }
  return { kind: 'error', message: 'Say what to rejudge: --attempt <id> or --problem <id>.' };
}
