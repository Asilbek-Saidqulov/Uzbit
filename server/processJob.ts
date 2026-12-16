import type { JudgeProblem, Language } from '../src/judge/types';
import { judgeOnServer, languageIdFor, type Judge0Job } from '../src/judge/engine/serverJudge';
import type { Judge0Runner } from './judge0Backend';
import type { HiddenTestsLoader } from './hiddenTests';
import { defaultPolicy } from '../src/judge/engine/compare';
import type { JudgeBase } from './judgeInfo';
import type { Logger } from './log';
import type { ClaimedJob, Completion, QueueStore } from './queue';
import { testSetHash } from './testSet';

export interface JobDeps {
  store: QueueStore;
  hiddenTests: Pick<HiddenTestsLoader, 'forProblem'>;
  runBatch: Judge0Runner;
  getProblem: (id: string) => JudgeProblem | undefined;
  languageIds: Partial<Record<string, number>>;
  worker: string;
  /** Facts about the judge (backend, version, build) saved with every result. Best effort: failure never blocks judging. */
  judgeInfo?: () => Promise<JudgeBase>;
  /** How often to extend the lease while a job runs. Must be well under the 2 minute lease. */
  heartbeatMs: number;
  log: Logger;
  sleep?: (ms: number) => Promise<void>;
}

/** judged: a verdict was saved. failed: saved as "judge unavailable", counts for nothing. lost: the job is no longer ours; nothing was saved. */
export type JobOutcome = 'judged' | 'failed' | 'lost' | 'unsaved';

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const failed = (message: string, total = 0): Completion => ({ status: 'failed', verdict: 'unavailable', passed: 0, total, maxTimeMs: 0, message });

/** Judges one claimed job and saves the result, unless the job was taken away in the meantime. Never throws. */
export async function processJob(deps: JobDeps, job: ClaimedJob): Promise<JobOutcome> {
  const { store, worker, log } = deps;
  const sleep = deps.sleep ?? sleepReal;
  const started = Date.now();
  let lost = false;

  const heartbeat = setInterval(() => {
    store.heartbeat(job.id, worker).then(
      (ok) => {
        if (ok) return;
        lost = true;
        clearInterval(heartbeat); // the job is no longer ours: stop asking
        log('warn', 'lease_lost', { job: job.id });
      },
      (e) => log('warn', 'heartbeat_error', { job: job.id, error: String(e) })
    );
  }, deps.heartbeatMs);
  heartbeat.unref?.(); // a timer must never be the reason a process stays alive

  async function compute(): Promise<Completion> {
    const problem = deps.getProblem(job.problem_id);
    const languageId = languageIdFor(job.language as Language, deps.languageIds);
    if (!problem || !languageId) return failed('Unsupported problem or language.');

    let hidden;
    try {
      hidden = await deps.hiddenTests.forProblem(problem.id);
    } catch (e) {
      log('error', 'tests_unavailable', { job: job.id, problem: problem.id, error: String(e) });
      return failed('This problem cannot be judged right now. Nothing was recorded; try again later.');
    }

    const allTests = [...problem.tests, ...hidden];
    const result = await judgeOnServer({
      problem,
      tests: allTests,
      code: job.code,
      language: job.language,
      languageId,
      runBatch: (jobs: Judge0Job[]) =>
        deps.runBatch(jobs, {
          onAccepted: async () => { await store.markChecking(job.id, worker).catch(() => false); },
          shouldStop: () => lost,
        }),
    });
    if (result.verdict === 'unavailable') return failed(result.message, result.total);

    // Enough to explain this verdict later: which tests, which judge, which limits, what happened on every test.
    let base: JudgeBase = {};
    try {
      base = (await deps.judgeInfo?.()) ?? {};
    } catch {
      /* optional detail */
    }
    return {
      status: 'judged',
      verdict: result.verdict,
      passed: result.passed,
      total: result.total,
      maxTimeMs: result.maxTimeMs,
      message: result.message,
      results: result.tests,
      testSetHash: testSetHash(allTests),
      judgeInfo: { ...base, languageId, language: job.language, compare: (problem.compare ?? defaultPolicy(problem.mode)).kind, limits: result.limits },
    };
  }

  let completion: Completion;
  try {
    completion = await compute();
  } catch (e) {
    log('error', 'judge_crashed', { job: job.id, error: String(e) });
    completion = failed('The judge hit an unexpected error. Nothing was recorded; try again.');
  } finally {
    clearInterval(heartbeat);
  }

  if (lost) return 'lost';

  // Saving can fail for a moment (network). A few tries; after that the lease expires and the job is judged again.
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
