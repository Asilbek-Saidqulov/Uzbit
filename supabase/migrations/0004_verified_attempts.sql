-- Uzbit: server-verified solves. Run once in the Supabase SQL editor, after 0003.
--
-- Until now the browser judged submissions and saved the verdict itself, so anyone could save a fake "accepted".
-- From now on:
--   * Submissions are judged by api/submit.ts, on Judge0, against hidden tests that never reach the browser.
--   * Only that function (using the service role key) can write attempts, and it marks them verified.
--   * Rating counts verified attempts only.
--
-- Everything saved before this point came from the browser. It stays in the table (verified = false) as history,
-- but it no longer counts, so every rating starts again from zero.

alter table public.attempts add column if not exists verified boolean not null default false;

-- The browser may read its own attempts and nothing else. No insert, no update, no delete:
-- deleting failed tries would otherwise erase the points they cost.
drop policy if exists "attempts: insert own" on public.attempts;
drop policy if exists "attempts: delete own" on public.attempts;
revoke insert, update, delete on public.attempts from anon, authenticated;

-- The same scoring as 0003, counting verified attempts only.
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
     where user_id = target and verdict = 'accepted' and verified
     group by problem_id
  ),
  scored as (
    select pp.points as base,
           least(
             (select count(*) from public.attempts a
               where a.user_id = target
                 and a.verified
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

-- Start everyone again from what is verified (nothing yet).
select public.recompute_stats(id) from public.profiles;
