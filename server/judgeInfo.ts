import type { Judge0Config } from './config';

/** Facts about the judge that are the same for every submission: what backend, which Judge0 version, which build of the worker. */
export type JudgeBase = Record<string, unknown>;

/**
 * Describes the judge once and remembers it. The Judge0 version comes from its /about endpoint; if that cannot be read
 * (it never blocks judging) the version is simply left out. A failed lookup is retried after a minute.
 */
export function createJudgeInfo(
  config: Judge0Config,
  options: { worker: string; env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; now?: () => number } = { worker: 'worker' }
): () => Promise<JudgeBase> {
  const doFetch = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const env = options.env ?? {};
  // Render sets RENDER_GIT_COMMIT; other hosts may set GIT_SHA or SOURCE_VERSION.
  const build = (env.RENDER_GIT_COMMIT || env.GIT_SHA || env.SOURCE_VERSION || '').trim().slice(0, 12) || undefined;

  let cached: { at: number; info: JudgeBase; complete: boolean } | null = null;

  return async () => {
    if (cached && (cached.complete || now() - cached.at < 60_000)) return cached.info;
    let version: string | undefined;
    try {
      const res = await doFetch(`${config.baseUrl}/about`, { headers: config.headers });
      if (res.ok) {
        const v = ((await res.json()) as { version?: unknown }).version;
        if (typeof v === 'string' && v.length < 40) version = v;
      }
    } catch {
      /* the version is nice to have, not needed to judge */
    }
    const info: JudgeBase = { backend: config.kind, ...(version && { judge0: version }), worker: options.worker, ...(build && { build }) };
    cached = { at: now(), info, complete: version !== undefined };
    return info;
  };
}
