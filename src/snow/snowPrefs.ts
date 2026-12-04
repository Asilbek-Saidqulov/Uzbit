/** Snow settings: when the season runs, and the reader's on/off choice. */

const KEY = 'uzbit:snow:v1';
const CAPTION_KEY = 'uzbit:snow-caption:v1';

/** Snow falls from 1 December to the end of February. `?snow=1` forces it on, `?snow=0` forces it off. */
export function inSnowSeason(now: Date = new Date()): boolean {
  const month = now.getMonth(); // 0 = January
  return month === 11 || month === 0 || month === 1;
}

/** The saved choice, or null when the reader has not chosen. */
export function loadSnowChoice(): boolean | null {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === 'on' ? true : v === 'off' ? false : null;
  } catch {
    return null;
  }
}

export function saveSnowChoice(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* ignore */
  }
}

/** Whether snow should start on: the address wins, then the reader's choice, then the season. */
export function initialSnow(search: string = window.location.search, now: Date = new Date()): boolean {
  const q = new URLSearchParams(search).get('snow');
  if (q === '1') return true;
  if (q === '0') return false;
  return loadSnowChoice() ?? inSnowSeason(now);
}

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The caption is shown once per browser session, so it never nags while someone browses. */
export function captionSeenThisSession(): boolean {
  try {
    return window.sessionStorage.getItem(CAPTION_KEY) !== null;
  } catch {
    return false;
  }
}

export function markCaptionSeen(): void {
  try {
    window.sessionStorage.setItem(CAPTION_KEY, '1');
  } catch {
    /* ignore */
  }
}
