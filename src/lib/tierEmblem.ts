/**
 * The tier emblem is a 3x3 grid of squares, numbered 0 to 8 row by row. Each tier fills in more of them,
 * from one square in the middle (Newcomer) to the whole grid (Master). Empty squares stay as outlines,
 * so you can see what is left to earn.
 */

/** The order squares fill in: the centre, then a vertical bar, a plus, and finally the corners. */
export const EMBLEM_FILL_ORDER: readonly number[] = [4, 1, 7, 3, 5, 0, 2, 6, 8];

/** How many squares are filled at each tier. One entry for every tier in TIERS. */
export const EMBLEM_CELLS_PER_TIER: readonly number[] = [1, 3, 5, 7, 9];

/** Squares filled at a tier, in the order they appear. */
export function filledCells(tierIndex: number): number[] {
  const i = Math.max(0, Math.min(tierIndex, EMBLEM_CELLS_PER_TIER.length - 1));
  return EMBLEM_FILL_ORDER.slice(0, EMBLEM_CELLS_PER_TIER[i]);
}

/** Squares the next tier would add. Empty at the top. */
export function nextCells(tierIndex: number): number[] {
  const i = Math.max(0, Math.min(tierIndex, EMBLEM_CELLS_PER_TIER.length - 1));
  if (i >= EMBLEM_CELLS_PER_TIER.length - 1) return [];
  return EMBLEM_FILL_ORDER.slice(EMBLEM_CELLS_PER_TIER[i], EMBLEM_CELLS_PER_TIER[i + 1]);
}
