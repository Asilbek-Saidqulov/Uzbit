import { backendConfigured, supabase } from '@/lib/supabase';
import {
  publicProfileFromRow,
  rankLeaderboardRows,
  type LeaderboardEntry,
  type LeaderboardSort,
} from '../profileTypes';
import { tierFor } from '../scoring';

/** Only public columns from the read-only public_profiles view; never query email, display_name, or id. */
const PUBLIC_PROFILE_COLUMNS = 'username, rating, xp, solved, lessons_done, created_at';
const DEFAULT_LIMIT = 100;

export interface FetchLeaderboardOptions {
  sortBy?: LeaderboardSort;
  limit?: number;
  viewerUsername?: string | null;
}

export type LeaderboardResult =
  | { status: 'unconfigured' }
  | { status: 'error' }
  | { status: 'ready'; entries: LeaderboardEntry[]; totalCount: number; viewerEntry: LeaderboardEntry | null };

/**
 * Fetches all-time ranked public profiles from the read-only public_profiles view.
 * When the signed-in viewer has a public username outside the fetched page, resolves
 * their exact rank with a separate count query so they always see where they stand.
 */
export async function fetchLeaderboard({
  sortBy = 'rating',
  limit = DEFAULT_LIMIT,
  viewerUsername = null,
}: FetchLeaderboardOptions = {}): Promise<LeaderboardResult> {
  if (!backendConfigured || !supabase) return { status: 'unconfigured' };

  const primary = sortBy === 'xp' ? 'xp' : 'rating';
  const secondary = sortBy === 'xp' ? 'rating' : 'xp';

  const { data, error, count } = await supabase
    .from('public_profiles')
    .select(PUBLIC_PROFILE_COLUMNS, { count: 'exact' })
    .order(primary, { ascending: false })
    .order(secondary, { ascending: false })
    .order('created_at', { ascending: true })
    .range(0, Math.max(0, limit - 1));

  if (error) return { status: 'error' };

  const entries = rankLeaderboardRows(data ?? [], sortBy);
  const totalCount = typeof count === 'number' ? Math.max(count, entries.length) : entries.length;

  let viewerEntry: LeaderboardEntry | null = null;
  if (viewerUsername) {
    const inList = entries.find((entry) => entry.username === viewerUsername) ?? null;
    if (inList) {
      viewerEntry = inList;
    } else {
      const { data: viewerRow, error: viewerError } = await supabase
        .from('public_profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        .eq('username', viewerUsername)
        .maybeSingle();

      const viewer = !viewerError ? publicProfileFromRow(viewerRow) : null;
      if (viewer) {
        const pVal = sortBy === 'xp' ? viewer.xp : viewer.rating;
        const sVal = sortBy === 'xp' ? viewer.rating : viewer.xp;
        const { count: aheadCount, error: rankError } = await supabase
          .from('public_profiles')
          .select('username', { count: 'exact', head: true })
          .or(`${primary}.gt.${pVal},and(${primary}.eq.${pVal},${secondary}.gt.${sVal})`);

        if (!rankError && typeof aheadCount === 'number') {
          viewerEntry = {
            ...viewer,
            rank: aheadCount + 1,
            tier: tierFor(viewer.rating),
          };
        }
      }
    }
  }

  return { status: 'ready', entries, totalCount, viewerEntry };
}
