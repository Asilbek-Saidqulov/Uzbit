/**
 * A limit on how many test runs this worker keeps at Judge0 at once.
 *
 * Why: Judge0 does a fixed number of runs at a time and queues the rest. A submission is up to 20 runs. If the worker
 * sends more than Judge0 can finish within the client's deadline, batches time out, the work is thrown away, and
 * Judge0 keeps burning time on runs nobody is waiting for. A budget keeps Judge0's queue short enough that every
 * batch finishes in time. A batch that has to wait for the budget simply waits (holding its place and its lease)
 * BEFORE it is sent, so its 20 second deadline only measures time at Judge0.
 *
 * Fairness: strictly first come, first served. A big batch at the head is never overtaken by smaller ones behind it.
 */

export interface RunBudgetStats {
  capacity: number;
  /** Runs currently reserved (in flight at Judge0, or held after an abandoned batch). */
  inUse: number;
  /** Batches waiting for room. */
  waiting: number;
}

export interface RunLease {
  /** Gives the runs back. Safe to call more than once. */
  release(): void;
  /** Gives the runs back after `ms`, for a batch that was abandoned and may still be running at Judge0. */
  holdFor(ms: number): void;
}

export interface RunBudget {
  /**
   * Reserves room for `runs` runs, waiting its turn. A batch larger than the whole budget gets the whole budget, so it
   * can still run. Resolves null if `signal` aborts while waiting (the job was taken away), in which case nothing is held.
   */
  acquire(runs: number, options?: { signal?: AbortSignal }): Promise<RunLease | null>;
  stats(): RunBudgetStats;
}

interface Waiter {
  need: number;
  grant: () => void;
}

export function createRunBudget(capacity: number): RunBudget {
  const size = Math.max(1, Math.floor(capacity));
  let inUse = 0;
  const queue: Waiter[] = [];

  const lease = (need: number): RunLease => {
    let held = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      if (!held) return;
      held = false;
      if (timer) clearTimeout(timer);
      inUse -= need;
      serve();
    };
    return {
      release,
      holdFor(ms) {
        if (!held) return;
        if (!(ms > 0)) return release();
        timer = setTimeout(release, ms);
        timer.unref?.(); // a hold must never be the reason a process stays alive
      },
    };
  };

  /** Hands room to waiters in order, for as long as the one at the head fits. */
  function serve() {
    while (queue.length && inUse + queue[0].need <= size) {
      const next = queue.shift()!;
      inUse += next.need;
      next.grant();
    }
  }

  return {
    acquire(runs, options = {}) {
      const need = Math.min(size, Math.max(1, Math.floor(runs)));
      const { signal } = options;
      if (signal?.aborted) return Promise.resolve(null);
      if (queue.length === 0 && inUse + need <= size) {
        inUse += need;
        return Promise.resolve(lease(need));
      }
      return new Promise<RunLease | null>((resolve) => {
        const waiter: Waiter = {
          need,
          grant: () => {
            signal?.removeEventListener('abort', onAbort);
            resolve(lease(need));
          },
        };
        const onAbort = () => {
          const at = queue.indexOf(waiter);
          if (at === -1) return; // already granted
          queue.splice(at, 1);
          resolve(null);
          serve(); // the one behind it may fit now
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        queue.push(waiter);
      });
    },
    stats: () => ({ capacity: size, inUse, waiting: queue.length }),
  };
}
