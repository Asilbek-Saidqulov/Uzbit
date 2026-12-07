/** The New Year countdown: which state to show, and the numbers in it. All times are the visitor's own clock. */

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export type NewYearState = { kind: 'countdown'; parts: CountdownParts } | { kind: 'hello' };

export function partsFromMs(ms: number): CountdownParts {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

/**
 * In December it counts down to midnight on 1 January. On 1 January it says hello.
 * The rest of the year it shows nothing. `force` (the `?newyear=1` address) shows the countdown any day, for trying it out.
 */
export function newYearState(now: Date, force = false): NewYearState | null {
  const month = now.getMonth();
  if (month === 0 && now.getDate() === 1 && !force) return { kind: 'hello' };
  if (month === 11 || force) {
    const target = new Date(now.getFullYear() + (month === 0 && force ? 0 : 1), 0, 1);
    return { kind: 'countdown', parts: partsFromMs(target.getTime() - now.getTime()) };
  }
  return null;
}
