-- Uzbit: usernames, rating and XP, and public profiles.
-- Run once in the Supabase SQL editor (or with `supabase db push`), after 0001 and 0002.
-- The scoring rules here mirror src/lib/scoring.ts and the username rules mirror src/lib/username.ts.
-- A test (src/lib/scoring.migration.test.ts) reads this file and fails if they drift apart.
--
-- Trust: rating and XP are worked out in the database from the user's own attempts and lesson progress.
-- Nobody can write them directly. What this does NOT yet prevent is a user inserting a fake "accepted" attempt,
-- because judging still happens in the browser. Closing that is the next step (server-verified solves),
-- and it only changes where verdicts come from, not any rule in this file.

-- 1. Profile columns ---------------------------------------------------------

alter table public.profiles
  add column if not exists username text,
  add column if not exists username_changed_at timestamptz,
  add column if not exists rating integer not null default 0,
  add column if not exists xp integer not null default 0,
  add column if not exists solved integer not null default 0,
  add column if not exists lessons_done integer not null default 0;

-- Lowercase letters, digits and single underscores; 3 to 20 characters; starts with a letter; no trailing underscore.
alter table public.profiles drop constraint if exists profiles_username_format;
alter table public.profiles add constraint profiles_username_format check (
  username is null
  or (username ~ '^[a-z][a-z0-9_]{2,19}$' and username !~ '__' and username !~ '_$')
);
create unique index if not exists profiles_username_key on public.profiles (username);
create index if not exists profiles_rating_idx on public.profiles (rating desc) where username is not null;

-- A signed-in user may change their display name and nothing else on their row.
-- Without this, the "update own" policy would let anyone write their own rating.
revoke update on public.profiles from anon, authenticated;
grant update (display_name) on public.profiles to authenticated;

-- 2. Username rules ----------------------------------------------------------

create or replace function public.username_reserved(candidate text)
returns boolean
language sql
immutable
as $$
  select lower(candidate) = any (array['admin', 'administrator', 'moderator', 'mod', 'staff', 'support', 'help', 'system', 'root', 'official', 'team', 'uzbit', 'judge', 'api', 'www', 'null', 'undefined', 'login', 'signup', 'dashboard', 'learn', 'explore', 'practice', 'profile', 'settings', 'leaderboard', 'u', 'me']);
$$;

-- Can this username be taken? Used for the live check while typing.
create or replace function public.username_available(candidate text)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select candidate is not null
    and lower(trim(candidate)) ~ '^[a-z][a-z0-9_]{2,19}$'
    and lower(trim(candidate)) !~ '__'
    and lower(trim(candidate)) !~ '_$'
    and not public.username_reserved(trim(candidate))
    and not exists (select 1 from public.profiles where username = lower(trim(candidate)));
$$;

-- Choose or change your username. The first choice is free; after that, once every 30 days.
-- Errors, by message: not_signed_in, invalid_username, reserved_username, changed_recently, username_taken.
create or replace function public.set_username(new_username text)
returns text
language plpgsql
security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  clean text := lower(trim(new_username));
  current_name text;
  changed timestamptz;
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if clean is null or clean !~ '^[a-z][a-z0-9_]{2,19}$' or clean ~ '__' or clean ~ '_$' then
    raise exception 'invalid_username' using errcode = '22023';
  end if;
  if public.username_reserved(clean) then
    raise exception 'reserved_username' using errcode = '22023';
  end if;

  -- Accounts made before the profile trigger existed have no row yet.
  insert into public.profiles (id) values (uid) on conflict (id) do nothing;

  select username, username_changed_at into current_name, changed
    from public.profiles where id = uid for update;

  if current_name = clean then
    return clean;
  end if;
  if current_name is not null and changed is not null and changed > now() - interval '30 days' then
    raise exception 'changed_recently' using errcode = 'P0001';
  end if;

  begin
    update public.profiles set username = clean, username_changed_at = now() where id = uid;
  exception when unique_violation then
    raise exception 'username_taken' using errcode = '23505';
  end;
  return clean;
end;
$$;

revoke all on function public.username_available(text) from public;
revoke all on function public.set_username(text) from public, anon;
grant execute on function public.username_available(text) to anon, authenticated;
grant execute on function public.set_username(text) to authenticated;

-- 3. Problem points ----------------------------------------------------------
-- One row per problem: easy 10, medium 25, hard 50. Add a row when you add a problem.

create table if not exists public.problem_points (
  problem_id text primary key,
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  points integer not null check (points > 0)
);
alter table public.problem_points enable row level security;
drop policy if exists "problem_points: read all" on public.problem_points;
create policy "problem_points: read all" on public.problem_points for select using (true);
revoke insert, update, delete on public.problem_points from anon, authenticated;

insert into public.problem_points (problem_id, difficulty, points) values
  ('ab-sum', 'easy', 10),
  ('sum-n', 'easy', 10),
  ('reverse-str', 'easy', 10),
  ('max-subarray', 'medium', 25),
  ('binary-search', 'medium', 25),
  ('gcd', 'easy', 10),
  ('popcount', 'easy', 10),
  ('py-beg-fib', 'easy', 10),
  ('py-int-primes', 'medium', 25),
  ('py-adv-binary-search', 'hard', 50),
  ('py-mast-simpson', 'hard', 50),
  ('js-beg-pythagoras', 'easy', 10),
  ('js-int-matrix', 'medium', 25),
  ('js-adv-convex-hull', 'hard', 50),
  ('js-mast-bezier', 'hard', 50)
on conflict (problem_id) do update set difficulty = excluded.difficulty, points = excluded.points;

-- 4. Scoring -----------------------------------------------------------------
-- For each problem with an accepted attempt, only the first accepted one counts.
-- Each wrong_answer, runtime_error or time_limit before it costs 1 point, at most 30% of the problem's points.
-- XP = rating + 5 for every finished lesson.

create or replace function public.recompute_stats(target uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  new_rating integer;
  new_solved integer;
  new_lessons integer;
begin
  with first_ok as (
    select problem_id, min(created_at) as solved_at
      from public.attempts
     where user_id = target and verdict = 'accepted'
     group by problem_id
  ),
  scored as (
    select pp.points as base,
           least(
             (select count(*) from public.attempts a
               where a.user_id = target
                 and a.problem_id = f.problem_id
                 and a.created_at < f.solved_at
                 and a.verdict in ('wrong_answer', 'runtime_error', 'time_limit')),
             floor(pp.points * 0.3)::integer
           ) as penalty
      from first_ok f
      join public.problem_points pp on pp.problem_id = f.problem_id
  )
  select coalesce(sum(base - penalty), 0)::integer, count(*)::integer
    into new_rating, new_solved
    from scored;

  select count(*)::integer into new_lessons
    from public.progress p,
         jsonb_each(coalesce(p.data -> 'lessons', '{}'::jsonb)) as lesson
   where p.user_id = target
     and (lesson.value ->> 'done') is not null;

  update public.profiles
     set rating = new_rating,
         solved = new_solved,
         lessons_done = new_lessons,
         xp = new_rating + new_lessons * 5
   where id = target;
end;
$$;

-- Nobody calls this from the browser: it runs from the triggers below, and from this migration.
revoke all on function public.recompute_stats(uuid) from public, anon, authenticated;

create or replace function public.recompute_stats_trigger()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.recompute_stats(old.user_id);
  else
    perform public.recompute_stats(new.user_id);
  end if;
  return null;
end;
$$;

drop trigger if exists attempts_recompute_stats on public.attempts;
create trigger attempts_recompute_stats
  after insert or delete on public.attempts
  for each row execute function public.recompute_stats_trigger();

drop trigger if exists progress_recompute_stats on public.progress;
create trigger progress_recompute_stats
  after insert or update on public.progress
  for each row execute function public.recompute_stats_trigger();

-- Fill in everyone who is already here.
select public.recompute_stats(id) from public.profiles;

-- 5. Public profiles ---------------------------------------------------------
-- The only thing anyone, signed in or not, can read about another person: handle, scores, and when they joined.
-- No email, no display name, no id. Only people who have chosen a username appear.
-- This view runs with its owner's rights on purpose, so it can read rows the profiles policy hides.
-- (Supabase's linter may flag it as "security definer view"; it exposes only these columns.)

create or replace view public.public_profiles as
  select username, rating, xp, solved, lessons_done, created_at
    from public.profiles
   where username is not null;

-- A plain view like this one can be written through, using its owner's rights. Take every right away first, then give back reading only.
revoke all on public.public_profiles from public, anon, authenticated;
grant select on public.public_profiles to anon, authenticated;
