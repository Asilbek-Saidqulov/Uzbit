import type { JudgeProblem, Language } from '../src/judge/types';
import { judgeOnServer, languageIdFor, type Judge0Job } from '../src/judge/engine/serverJudge';
import { JudgeRejected, type Judge0Runner } from './judge0Backend';
import type { HiddenTestsLoader } from './hiddenTests';
import { defaultPolicy } from '../src/judge/engine/compare';
import type { JudgeBase } from './judgeInfo';
import type { JudgeBreaker } from './judgeBreaker';
import type { Logger } from './log';
import type { ClaimedJob, Completion, QueueStore } from './queue';
import type { RunBudget } from './runBudget';
import { testSetHash } from './testSet';

export interface JobDeps {
  store: QueueStore;
  hiddenTests: Pick<HiddenTestsLoader, 'forProblem'>;
  runBatch: Judge0Runner;
  /** Finds a problem. May be asynchronous (the problem catalog reads the database). Undefined means it cannot be judged. */
  getProblem: (id: string) => JudgeProblem | undefined | Promise<JudgeProblem | undefined>;
  languageIds: Partial<Record<string, number>>;
  worker: string;
  /** Facts about the judge (backend, version, build) saved with every result. Best effort: failure never blocks judging. */
  judgeInfo?: () => Promise<JudgeBase>;
  /** How often to extend the lease while a job runs. Must be well under the 2 minute lease. */
  heartbeatMs: number;
  log: Logger;
  sleep?: (ms: number) => Promise<void>;
  /**
   * The circuit breaker the runner reports to. The worker's slots wait on it before claiming, so no new work is taken
   * while the judge is failing. Optional: without it the worker claims regardless.
   */
  breaker?: JudgeBreaker;
  /** The run budget the runner draws on. Only read, for the worker's status. */
  budget?: RunBudget;
}

/**
 * judged:  a verdict was saved.
 * retried: the judge could not run it; it went back in the queue to be judged again.
 * failed:  saved as "judge unavailable", counts for nothing (its retries ran out, or it can never be judged).
 * lost:    the job is no longer ours; nothing was saved.
 * unsaved: the result could not be saved; the lease will expire and the job will be judged again.
 */
export type JobOutcome = 'judged' | 'retried' | 'failed' | 'lost' | 'unsaved';

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const failed = (message: string, total = 0): Completion => ({ status: 'failed', verdict: 'unavailable', passed: 0, total, maxTimeMs: 0, message });

type Computed = { kind: 'save'; completion: Completion } | { kind: 'retry'; message: string; total: number };

/** Judges one claimed job and saves the result (or hands it back for a retry), unless the job was taken away in the meantime. Never throws. */
export async function processJob(deps: JobDeps, job: ClaimedJob): Promise<JobOutcome> {
  const { store, worker, log } = deps;
  const sleep = deps.sleep ?? sleepReal;
  const started = Date.now();
  let lost = false;
  /** Aborts the wait for room in the run budget when the job is taken away. */
  const gone = new AbortController();

  const heartbeat = setInterval(() => {
    store.heartbeat(job.id, worker).then(
      (ok) => {
        if (ok) return;
        lost = true;
        gone.abort();
        clearInterval(heartbeat); // the job is no longer ours: stop asking
        log('warn', 'lease_lost', { job: job.id });
      },
      (e) => log('warn', 'heartbeat_error', { job: job.id, error: String(e) })
    );
  }, deps.heartbeatMs);
  heartbeat.unref?.(); // a timer must never be the reason a process stays alive

  async function compute(): Promise<Computed> {
    const save = (completion: Completion): Computed => ({ kind: 'save', completion });
    let problem: JudgeProblem | undefined;
    try {
      problem = await deps.getProblem(job.problem_id);
    } catch (e) {
      // The lookup itself failed (the catalog never throws, so this is a bug or something unexpected). Not the person's fault: try again.
      log('error', 'problem_lookup_failed', { job: job.id, problem: job.problem_id, error: String(e) });
      return { kind: 'retry', message: 'The problem could not be loaded right now. Try again in a moment.', total: 0 };
    }
    const languageId = languageIdFor(job.language as Language, deps.languageIds);
    if (!problem || !languageId) return save(failed('Unsupported problem or language.'));

    let hidden;
    try {
      hidden = await deps.hiddenTests.forProblem(problem.id);
    } catch (e) {
      log('error', 'tests_unavailable', { job: job.id, problem: problem.id, error: String(e) });
      return save(failed('This problem cannot be judged right now. Nothing was recorded; try again later.'));
    }

    const allTests = [...problem.tests, ...hidden];
    const refusal: { error: JudgeRejected | null } = { error: null }; // set from inside the runner callback
    const result = await judgeOnServer({
      problem,
      tests: allTests,
      code: job.code,
      language: job.language,
      languageId,
      runBatch: async (jobs: Judge0Job[]) => {
        try {
          return await deps.runBatch(jobs, {
            onAccepted: async () => { await store.markChecking(job.id, worker).catch(() => false); },
            shouldStop: () => lost,
            signal: gone.signal,
          });
        } catch (e) {
          if (e instanceof JudgeRejected) refusal.error = e;
          throw e;
        }
      },
    });
    if (result.verdict === 'unavailable') {
      if (refusal.error) {
        // The judge understood the request and refused it. Asking again cannot change that.
        log('error', 'judge_rejected', { job: job.id, problem: problem.id, language: job.language, status: refusal.error.status });
        return save(failed('The judge refused this submission. Nothing was recorded.', result.total));
      }
      // The judge was unreachable, busy, or failing inside: not the person's fault, so it is tried again, not failed.
      if (result.retryable) return { kind: 'retry', message: result.message, total: result.total };
      return save(failed(result.message, result.total));
    }

    // Enough to explain this verdict later: which tests, which judge, which limits, what happened on every test.
    let base: JudgeBase = {};
    try {
      base = (await deps.judgeInfo?.()) ?? {};
    } catch {
      /* optional detail */
    }
    return save({
      status: 'judged',
      verdict: result.verdict,
      passed: result.passed,
      total: result.total,
      maxTimeMs: result.maxTimeMs,
      message: result.message,
      results: result.tests,
      testSetHash: testSetHash(allTests),
      // problemVersion says which published version of the problem this was judged against; null means the built-in fallback.
      judgeInfo: { ...base, languageId, language: job.language, problemVersion: problem.version ?? null, compare: (problem.compare ?? defaultPolicy(problem.mode)).kind, limits: result.limits },
    });
  }

  let computed: Computed;
  try {
    computed = await compute();
  } catch (e) {
    log('error', 'judge_crashed', { job: job.id, error: String(e) });
    computed = { kind: 'save', completion: failed('The judge hit an unexpected error. Nothing was recorded; try again.') };
  } finally {
    clearInterval(heartbeat);
  }

  if (lost) return 'lost';

  // Saving can fail for a moment (network). A few tries; after that the lease expires and the job is judged again.
  if (computed.kind === 'retry') {
    const { message, total } = computed;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await store.retry(job.id, worker, { message, total });
        if (result === 'lost') {
          log('warn', 'result_dropped', { job: job.id, reason: 'no longer this worker\'s job' });
          return 'lost';
        }
        const fields = { job: job.id, problem: job.problem_id, language: job.language, reason: message, ms: Date.now() - started };
        if (result === 'requeued') {
          log('warn', 'job_retry', fields);
          return 'retried';
        }
        log('error', 'job_gave_up', fields);
        return 'failed';
      } catch (e) {
        log('warn', 'save_failed', { job: job.id, attempt: attempt + 1, error: String(e) });
        await sleep(200 * (attempt + 1));
      }
    }
    log('error', 'result_unsaved', { job: job.id });
    return 'unsaved';
  }

  const completion = computed.completion;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const saved = await store.complete(job.id, worker, completion);
      if (!saved) {
        log('warn', 'result_dropped', { job: job.id, reason: 'no longer this worker\'s job' });
        return 'lost';
      }
      log('info', 'job_done', { job: job.id, problem: job.problem_id, language: job.language, verdict: completion.verdict, ms: Date.now() - started });
      return completion.status;
    } catch (e) {
      log('warn', 'save_failed', { job: job.id, attempt: attempt + 1, error: String(e) });
      await sleep(200 * (attempt + 1));
    }
  }
  log('error', 'result_unsaved', { job: job.id });
  return 'unsaved';
}
