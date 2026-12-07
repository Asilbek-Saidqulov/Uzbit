export type Theme = 'dark' | 'light';

export const GRAPH_COLORS: Record<
  Theme,
  { bg: string; grid: string; axis: string; label: string; ink: string }
> = {
  dark: {
    bg: '#0c0b0a',
    grid: '#1f1e1b',
    axis: '#5a5750',
    label: '#9a978f',
    ink: '#f4f3ef',
  },
  light: {
    bg: '#f4f3ef',
    grid: '#e2dfd8',
    axis: '#a29f97',
    label: '#686661',
    ink: '#12110f',
  },
};

/** Curve colors, given to expressions in order. Chosen to read well on both backgrounds. */
/** Curve colours: bone first, then the vermilion, ochre and three muted tones that stay apart from each other on night. */
export const PALETTE = ['#F4F3EF', '#F2461E', '#D9B26B', '#9DB7A0', '#C99AA5', '#8FA3B8'];

/** [xmin, ymax, xmax, ymin], JSXGraph's bounding-box order. */
export const DEFAULT_BBOX: [number, number, number, number] = [-10, 7, 10, -7];