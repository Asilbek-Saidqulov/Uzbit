-- Step 0.3: temporarily stop counting time_limit as a rating penalty.
-- Infrastructure noise on the shared Judge0 should not cost points until the judge is self-hosted.
-- (wrong_answer and runtime_error still penalise.)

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
                 and a.verdict in ('wrong_answer', 'runtime_error')),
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

-- Recompute everyone so existing TLE penalties are removed.
select public.recompute_stats(id) from public.profiles;
