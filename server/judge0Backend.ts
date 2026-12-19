import { decodeJudge0Result, toBase64 } from '../src/judge/engine/proxyRules';
import type { Judge0Job } from '../src/judge/engine/serverJudge';
import type { Judge0Config } from './config';
import type { JudgeBreaker } from './judgeBreaker';
import type { RunBudget, RunLease } from './runBudget';

const UNFINISHED = (id: unknown) => typeof id !== 'number' || id <= 2; // Judge0: 1 = in queue, 2 = processing

export interface BatchHooks {
  /** Called once Judge0 has accepted the batch. */
  onAccepted?: () => void | Promise<void>;
  /** Polled between checks. Return true to give up (the job was taken away from this worker). */
  shouldStop?: () => boolean;
  /** Aborts the wait for room in the run budget (the job was taken away while it was waiting). */
  signal?: AbortSignal;
}

/**
 * Resolves to one decoded result per job, in order, or null when the judge could not be used right now: unreachable,
 * refusing, failing, too slow, or the job was taken away. Null always means "try again later".
 * Throws JudgeRejected when the judge understood the request and refused it for good.
 */
export type Judge0Runner = (jobs: Judge0Job[], hooks?: BatchHooks) => Promise<unknown[] | null>;

/** The judge answered and said this request is wrong (HTTP 400, 413 or 422). Retrying the same request cannot help. */
export class JudgeRejected extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'JudgeRejected';
  }
}
const REFUSED_FOR_GOOD = new Set([400, 413, 422]);

export interface RunnerDeps {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Limits how many runs are at the judge at once. Without it every batch is sent immediately. */
  budget?: RunBudget;
  /** Told how each batch went, so it can stop the worker taking work while the judge is failing. */
  breaker?: Pick<JudgeBreaker, 'success' | 'failure'>;
  /**
   * After giving up on a batch the judge may still be running it. Its room in the budget is kept for this long so the
   * judge is not given more work on top. Default 30 s.
   */
  abandonHoldMs?: number;
  /** Polling starts at config.pollIntervalMs and slows down while a batch takes long, up to this. Default 2 s. */
  pollMaxMs?: number;
}

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * The wait before poll number `k` (0 based): the base interval for the first three polls, then 1.5 times longer each
 * time, up to `max`. A batch that is done in a second is noticed as quickly as before; one stuck behind a busy judge
 * stops costing a request every 0.4 s.
 */
export function pollDelayMs(k: number, base: number, max: number): number {
  const cap = Math.max(base, max);
  return k < 3 ? base : Math.min(cap, Math.round(base * 1.5 ** (k - 2)));
}

/** Creates one batch on Judge0, waits for every run to finish, and returns the decoded results in order. */
export function createJudge0Runner(config: Judge0Config, deps: RunnerDeps = {}): Judge0Runner {
  const doFetch = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? sleepReal;
  const now = deps.now ?? Date.now;
  const holdMs = deps.abandonHoldMs ?? 30_000;
  const pollMax = deps.pollMaxMs ?? 2_000;

  return async (jobs, hooks = {}) => {
    let lease: RunLease | null = null;
    if (deps.budget) {
      lease = await deps.budget.acquire(jobs.length, { signal: hooks.signal });
      if (!lease) return null; // taken away while waiting for room; nothing was sent
    }

    // Room is given back when this batch is finished with. If it was sent and then abandoned, the judge may still be
    // working on it, so the room is held a while longer.
    let abandoned = false;
    const giveUp = (reason: string | null, sent: boolean): null => {
      if (sent) abandoned = true;
      if (reason !== null) deps.breaker?.failure(reason);
      return null;
    };

    try {
      let created: Response;
      try {
        created = await doFetch(`${config.baseUrl}/submissions/batch?base64_encoded=true`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...config.headers },
          body: JSON.stringify({
            submissions: jobs.map((j) => ({ ...j, source_code: toBase64(j.source_code), stdin: toBase64(j.stdin) })),
          }),
        });
      } catch (e) {
        return giveUp(`could not reach the judge: ${String(e).slice(0, 100)}`, false);
      }
      if (!created.ok) {
        if (REFUSED_FOR_GOOD.has(created.status)) {
          deps.breaker?.success(); // the judge is fine; this request is what it refused
          throw new JudgeRejected(created.status, `The judge refused the request (HTTP ${created.status}).`);
        }
        return giveUp(`the judge answered HTTP ${created.status}`, false);
      }
      let tokens: unknown[];
      try {
        tokens = ((await created.json()) as { token?: string }[]).map((t) => t?.token);
      } catch {
        return giveUp('the judge sent an unreadable answer', true);
      }
      if (tokens.length !== jobs.length || tokens.some((t) => typeof t !== 'string')) return giveUp('the judge sent back the wrong tokens', true);
      await hooks.onAccepted?.();

      const fields = 'token,status,stdout,stderr,compile_output,time,message,exit_code';
      const deadline = now() + config.deadlineMs;
      for (let k = 0; now() < deadline; k++) {
        await sleep(pollDelayMs(k, config.pollIntervalMs, pollMax));
        if (hooks.shouldStop?.()) return giveUp(null, true); // not the judge's fault: say nothing about its health
        let polled: Response;
        try {
          polled = await doFetch(`${config.baseUrl}/submissions/batch?tokens=${tokens.join(',')}&base64_encoded=true&fields=${fields}`, { headers: config.headers });
        } catch (e) {
          return giveUp(`could not reach the judge: ${String(e).slice(0, 100)}`, true);
        }
        if (!polled.ok) return giveUp(`the judge answered HTTP ${polled.status} while checking`, true);
        let body: { submissions?: { token?: string; status?: { id?: number } }[] };
        try {
          body = (await polled.json()) as typeof body;
        } catch {
          return giveUp('the judge sent an unreadable answer', true);
        }
        const byToken = new Map((body.submissions ?? []).map((r) => [r.token, r]));
        const ordered = tokens.map((t) => byToken.get(t as string));
        if (ordered.every((r) => r && !UNFINISHED(r.status?.id))) {
          // Every run ending in "Internal Error" (13) means the judge's sandbox is broken (a bad cgroup setup is the usual
          // cause), which is a sick judge and not a healthy one that happened to be slow.
          if (ordered.every((r) => r?.status?.id === 13)) deps.breaker?.failure('every run ended in Internal Error: the judge sandbox is not working');
          else deps.breaker?.success();
          return ordered.map((r) => decodeJudge0Result(r));
        }
      }
      return giveUp('the judge did not finish within the time allowed', true);
    } finally {
      if (lease) {
        if (abandoned) lease.holdFor(holdMs);
        else lease.release();
      }
    }
  };
}

/**
 * "Can the judge run something right now?", for the circuit breaker. It runs one tiny real program, so it proves the
 * whole path (credentials, queue, sandbox) and does not depend on any particular endpoint existing. The judge counts
 * as up when the run finishes with any status except Judge0's "Internal Error" (13), or when the judge answers that
 * it refuses the request (it is clearly alive). Unreachable, slow, or failing inside counts as down.
 *
 * Give it a runner WITHOUT a budget or a breaker, so probing never waits for room and never reports to itself.
 */
export function createJudgeProbe(run: Judge0Runner, languageId: number): () => Promise<boolean> {
  return async () => {
    try {
      const out = await run([{ source_code: 'print("ok")', language_id: languageId, stdin: '', cpu_time_limit: 2, wall_time_limit: 5, memory_limit: 128_000 }]);
      const id = (out?.[0] as { status?: { id?: unknown } } | undefined)?.status?.id;
      return typeof id === 'number' && id > 2 && id !== 13;
    } catch (e) {
      return e instanceof JudgeRejected;
    }
  };
}
