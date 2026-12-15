import { decodeJudge0Result, toBase64 } from '../src/judge/engine/proxyRules';
import type { Judge0Job } from '../src/judge/engine/serverJudge';
import type { Judge0Config } from './config';

const UNFINISHED = (id: unknown) => typeof id !== 'number' || id <= 2; // Judge0: 1 = in queue, 2 = processing

export interface BatchHooks {
  /** Called once Judge0 has accepted the batch. */
  onAccepted?: () => void | Promise<void>;
  /** Polled between checks. Return true to give up (the job was taken away from this worker). */
  shouldStop?: () => boolean;
}

export type Judge0Runner = (jobs: Judge0Job[], hooks?: BatchHooks) => Promise<unknown[] | null>;

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Creates one batch on Judge0, waits for every run to finish, and returns the decoded results in order. Null on any failure. */
export function createJudge0Runner(
  config: Judge0Config,
  deps: { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => number } = {}
): Judge0Runner {
  const doFetch = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? sleepReal;
  const now = deps.now ?? Date.now;

  return async (jobs, hooks = {}) => {
    const created = await doFetch(`${config.baseUrl}/submissions/batch?base64_encoded=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...config.headers },
      body: JSON.stringify({
        submissions: jobs.map((j) => ({ ...j, source_code: toBase64(j.source_code), stdin: toBase64(j.stdin) })),
      }),
    });
    if (!created.ok) return null;
    const tokens = ((await created.json()) as { token?: string }[]).map((t) => t?.token);
    if (tokens.length !== jobs.length || tokens.some((t) => typeof t !== 'string')) return null;
    await hooks.onAccepted?.();

    const fields = 'token,status,stdout,stderr,compile_output,time,message,exit_code';
    const deadline = now() + config.deadlineMs;
    while (now() < deadline) {
      await sleep(config.pollIntervalMs);
      if (hooks.shouldStop?.()) return null;
      const polled = await doFetch(`${config.baseUrl}/submissions/batch?tokens=${tokens.join(',')}&base64_encoded=true&fields=${fields}`, {
        headers: config.headers,
      });
      if (!polled.ok) return null;
      const rows = ((await polled.json()) as { submissions?: { token?: string; status?: { id?: number } }[] }).submissions ?? [];
      const byToken = new Map(rows.map((r) => [r.token, r]));
      const ordered = tokens.map((t) => byToken.get(t));
      if (ordered.every((r) => r && !UNFINISHED(r.status?.id))) return ordered.map((r) => decodeJudge0Result(r));
    }
    return null;
  };
}
