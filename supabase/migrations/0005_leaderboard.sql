-- Uzbit: leaderboard indexes for all-time standings.
-- Run once in the Supabase SQL editor (or with `supabase db push`), after 0003 and 0004.
-- Windowed (monthly/weekly/daily) queries will plug in later; all-time standings read
-- from the existing public.public_profiles view (which exposes only handle, scores, and join date).

create index if not exists profiles_rating_xp_idx
  on public.profiles (rating desc, xp desc, created_at asc)
  where username is not null;

create index if not exists profiles_xp_rating_idx
  on public.profiles (xp desc, rating desc, created_at asc)
  where username is not null;
