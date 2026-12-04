import type { AppTab } from './routes';

/** Reading pages sit on paper or night (the reader's choice). Instruments are always night. */
export type Tone = 'paper' | 'night';

export const TONES: Record<Tone, { label: string }> = {
  paper: { label: 'Paper' },
  night: { label: 'Night' },
};
export const TONE_ORDER: Tone[] = ['paper', 'night'];

const KEY = 'uzbit:tone:v1';

/** Pages built around a canvas, a 3D scene or an editor. A dark surface keeps the work in focus. */
const INSTRUMENT_TABS: AppTab[] = ['graphing', 'geometry', 'threed', 'code'];

export const isInstrument = (tab: AppTab | null): boolean => tab !== null && INSTRUMENT_TABS.includes(tab);

/** The surface a page is drawn on, given the reader's saved choice. */
export const toneFor = (tab: AppTab | null, preferred: Tone): Tone => (isInstrument(tab) ? 'night' : preferred);

export function loadTone(fallback: Tone = 'paper'): Tone {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === 'paper' || v === 'night' ? v : fallback;
  } catch {
    return fallback;
  }
}

export function saveTone(tone: Tone): void {
  try {
    window.localStorage.setItem(KEY, tone);
  } catch {
    /* ignore */
  }
}

/** Puts the surface on <html>, so the page edge, overscroll and portals all follow it. */
export function applyTone(tone: Tone): void {
  const root = document.documentElement;
  root.classList.remove('tone-paper', 'tone-night');
  root.classList.add(`tone-${tone}`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tone === 'paper' ? '#F4F3EF' : '#0C0B0A');
}
