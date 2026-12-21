import type { JudgeProblem } from '../types';
import { PROBLEM_ID, parseProblemRow } from './problemRow';

/**
 * Where problems come from: the database first, the built-in problems as a safety net.
 *
 * What a lookup does, in order:
 *   1. A published problem in the database wins, always (even if a built-in one has the same id).
 *   2. The database answers that the problem exists but is a draft or archived: it is NOT judgeable. The built-in copy is
 *      never used to get around that. This is how a problem is taken down.
 *   3. The database answers that it has no such problem at all: use the built-in one (this is the state before the seed
 *      has been applied, and how a deploy that is ahead of its migrations keeps working).
 *   4. The database cannot be read, or its row is malformed: keep serving what was last read from it for a while, and
 *      otherwise use the built-in one. A malformed row is logged as an error and never served. A problem this process has
 *      seen taken down (rule 2) stays not judgeable through an outage; the built-in copy does not bring it back.
 */

export interface CatalogSource {
  /** The live version of a published problem, as the raw row of the published_problems view, or null when there is none. Throws when the database cannot be read. */
  published(id: string): Promise<unknown | null>;
  /** 'draft' | 'published' | 'archived', or null when there is no such problem. Only asked when published() found nothing. */
  status(id: string): Promise<string | null>;
  listPublished(): Promise<unknown[]>;
  statuses(): Promise<{ id: string; status: string }[]>;
}

export interface ProblemCatalog {
  get(id: string): Promise<JudgeProblem | undefined>;
  /** Every problem that can be shown: published ones from the database, plus built-in ones the database knows nothing about. */
  list(): Promise<JudgeProblem[]>;
}

export interface CatalogOptions {
  source: CatalogSource;
  /** The built-in problems. */
  fallback: readonly JudgeProblem[];
  log?: (level: 'info' | 'warn' | 'error', event: string, fields?: Record<string, unknown>) => void;
  /** How long an answer is reused. Default 30 s. */
  ttlMs?: number;
  /** How long "not judgeable" / "built-in" answers are reused. Default 10 s, so a publish takes effect quickly. */
  missTtlMs?: number;
  /** How long an old database answer may still be served while the database is unreadable. Default 15 minutes. */
  staleMs?: number;
  /** Most remembered ids (people can ask for ids that do not exist). Default 500. */
  maxEntries?: number;
  now?: () => number;
}

interface Entry {
  at: number;
  ttl: number;
  /** undefined: not judgeable. */
  problem: JudgeProblem | undefined;
  fromDatabase: boolean;
}

export function createProblemCatalog(options: CatalogOptions): ProblemCatalog {
  const { source, fallback } = options;
  const log = options.log ?? (() => {});
  const ttlMs = options.ttlMs ?? 30_000;
  const missTtlMs = options.missTtlMs ?? 10_000;
  const staleMs = options.staleMs ?? 15 * 60_000;
  const maxEntries = options.maxEntries ?? 500;
  const now = options.now ?? Date.now;
  const builtIn = new Map(fallback.map((p) => [p.id, p]));
  const cache = new Map<string, Entry>();
  /** The last problem the database itself gave for each id, kept only to ride out a database outage. */
  const lastGood = new Map<string, { at: number; problem: JudgeProblem }>();
  /** Ids the database has said are drafts or archived. Remembered so that an outage cannot bring them back through the built-in copy. */
  const retired = new Set<string>();
  let listCache: { at: number; problems: JudgeProblem[] } | null = null;

  const remember = (id: string, entry: Omit<Entry, 'at'>) => {
    cache.delete(id);
    cache.set(id, { ...entry, at: now() });
    while (cache.size > maxEntries) cache.delete(cache.keys().next().value as string);
  };
  const keepGood = (id: string, problem: JudgeProblem) => {
    lastGood.delete(id);
    lastGood.set(id, { at: now(), problem });
    while (lastGood.size > maxEntries) lastGood.delete(lastGood.keys().next().value as string);
  };

  /** The database could not give a usable answer: use what it last said, or else the built-in problem. */
  function unreadable(id: string, why: string): JudgeProblem | undefined {
    const retryIn = Math.min(missTtlMs, 5_000); // do not ask a struggling database again on every call
    if (retired.has(id)) {
      log('warn', 'catalog_retired_stays_down', { problem: id, why });
      remember(id, { ttl: retryIn, problem: undefined, fromDatabase: false });
      return undefined;
    }
    const old = lastGood.get(id);
    if (old && now() - old.at < staleMs) {
      log('warn', 'catalog_serving_stale', { problem: id, why });
      remember(id, { ttl: retryIn, problem: old.problem, fromDatabase: true });
      return old.problem;
    }
    const problem = builtIn.get(id);
    log('warn', 'catalog_using_builtin', { problem: id, why, available: !!problem });
    remember(id, { ttl: retryIn, problem, fromDatabase: false });
    return problem;
  }

  return {
    async get(id) {
      if (typeof id !== 'string' || !PROBLEM_ID.test(id)) return undefined;
      const hit = cache.get(id);
      if (hit && now() - hit.at < hit.ttl) return hit.problem;

      try {
        const row = await source.published(id);
        if (row !== null) {
          const parsed = parseProblemRow(row);
          if (!parsed.ok) {
            log('error', 'catalog_invalid_row', { problem: id, error: parsed.error });
            return unreadable(id, 'the published row is malformed');
          }
          remember(id, { ttl: ttlMs, problem: parsed.problem, fromDatabase: true });
          keepGood(id, parsed.problem);
          retired.delete(id);
          return parsed.problem;
        }
        const status = await source.status(id);
        if (status !== 'published') lastGood.delete(id);
        if (status === 'draft' || status === 'archived') {
          retired.add(id);
          while (retired.size > maxEntries) retired.delete(retired.values().next().value as string);
        } else {
          retired.delete(id);
        }
        if (status === null) {
          const problem = builtIn.get(id);
          remember(id, { ttl: missTtlMs, problem, fromDatabase: false });
          return problem;
        }
        if (status === 'published') return unreadable(id, 'marked published but has no published version');
        remember(id, { ttl: missTtlMs, problem: undefined, fromDatabase: false }); // taken down: not judgeable
        return undefined;
      } catch (e) {
        return unreadable(id, `the database could not be read: ${String(e).slice(0, 120)}`);
      }
    },

    async list() {
      if (listCache && now() - listCache.at < ttlMs) return listCache.problems;
      try {
        const [rows, statuses] = await Promise.all([source.listPublished(), source.statuses()]);
        const fromDb = new Map<string, JudgeProblem>();
        for (const row of rows) {
          const parsed = parseProblemRow(row);
          if (parsed.ok) fromDb.set(parsed.problem.id, parsed.problem);
          else log('error', 'catalog_invalid_row', { error: parsed.error });
        }
        const known = new Map(statuses.map((s) => [s.id, s.status]));
        const result: JudgeProblem[] = [];
        // Built-in order first, so the list does not jump around; then problems that exist only in the database.
        for (const p of fallback) {
          const live = fromDb.get(p.id);
          if (live) result.push(live);
          else if (!known.has(p.id) || known.get(p.id) === 'published') result.push(p); // no row at all, or a row we could not read
        }
        const extra = [...fromDb.values()].filter((p) => !builtIn.has(p.id)).sort((a, b) => a.code.localeCompare(b.code));
        const problems = [...result, ...extra];
        listCache = { at: now(), problems };
        return problems;
      } catch (e) {
        log('warn', 'catalog_list_failed', { error: String(e).slice(0, 120) });
        return listCache?.problems ?? [...fallback];
      }
    },
  };
}
