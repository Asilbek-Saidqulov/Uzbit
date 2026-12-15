import type { SubmissionStatus } from '@/judge/storage';
import type { Verdict } from '@/judge/types';

/** What the client knows about one rated submission. */
export interface TrackedSubmission {
  id: string;
  status: SubmissionStatus;
  verdict: Verdict;
  passed: number;
  total: number;
  maxTimeMs: number;
  message: string;
  at: number;
  queuePosition: number;
}

export type RealtimeState = 'subscribed' | 'failed';

export interface TrackDeps {
  /** Asks the server (GET /api/submit?id=). Null when the request failed. */
  fetchStatus(id: string): Promise<TrackedSubmission | null>;
  /**
   * Optional push channel. Calls `onRow` with the fields of each change to this submission and `onState` when the
   * channel joins or fails. Returns a function that closes it. Absent when realtime is unavailable.
   */
  subscribe?(id: string, onRow: (row: Partial<TrackedSubmission>) => void, onState: (s: RealtimeState) => void): () => void;
}

export interface TrackOptions {
  /** Give up after this long. The submission stays queued on the server; only waiting here stops. */
  maxMs: number;
  /** Poll interval when there is no working realtime channel. */
  fastPollMs: number;
  /** Poll intervals as a safety net while the realtime channel is working. */
  queuedPollMs: number;
  runningPollMs: number;
  onProgress?: (p: { id: string; status: SubmissionStatus; queuePosition: number }) => void;
}

export const isUnfinished = (s: { status: string }) => s.status === 'queued' || s.status === 'sending' || s.status === 'checking';

/**
 * Follows a submission until it is judged or failed.
 *
 * With a working realtime channel the answer arrives the moment the worker saves it, and polling only slows down to a
 * safety net (it also supplies the queue position, which realtime does not carry). Without one, it polls quickly, so
 * a dead channel costs nothing but speed. The channel is always closed on the way out.
 */
export async function trackSubmission(initial: TrackedSubmission, options: TrackOptions, deps: TrackDeps): Promise<TrackedSubmission> {
  let current = initial;
  let realtimeUp = false;
  let wakeUp: (() => void) | null = null;
  const wake = () => wakeUp?.();

  const close = deps.subscribe?.(
    initial.id,
    (row) => {
      // The queue position is only known from the server; every other field comes from the pushed row.
      const { queuePosition: _ignored, ...fields } = row;
      current = { ...current, ...fields };
      wake();
    },
    (state) => {
      realtimeUp = state === 'subscribed';
      wake();
    }
  );

  const deadline = Date.now() + options.maxMs;
  const poll = async () => {
    const next = await deps.fetchStatus(initial.id).catch(() => null);
    // Never let an older answer undo a newer pushed one: a finished submission stays finished.
    if (next && (isUnfinished(current) || !isUnfinished(next))) current = next;
  };

  try {
    // The job may have changed between the POST and the channel joining. One immediate look closes that gap.
    if (close) await poll();

    while (isUnfinished(current) && Date.now() < deadline) {
      options.onProgress?.({ id: current.id, status: current.status, queuePosition: current.queuePosition });
      const interval = realtimeUp ? (current.status === 'queued' ? options.queuedPollMs : options.runningPollMs) : options.fastPollMs;

      let timer: ReturnType<typeof setTimeout> | undefined;
      const woken = new Promise<'wake' | 'tick'>((resolve) => {
        wakeUp = () => resolve('wake');
        timer = setTimeout(() => resolve('tick'), Math.min(interval, Math.max(0, deadline - Date.now())));
      });
      const why = await woken;
      clearTimeout(timer);
      wakeUp = null;

      if (why === 'tick') await poll();
    }
    return current;
  } finally {
    close?.();
  }
}
