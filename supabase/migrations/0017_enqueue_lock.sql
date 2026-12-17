-- 0017: close the race in enqueue_attempt.
--
-- Before: the function counted a person's recent submissions, then inserted. Two requests arriving together both
-- counted the same number and both inserted, so a script firing 40 requests at once got 28 through a limit of 8 a minute.
--
-- Now: a per-person transaction lock is taken first, so one person's enqueues run one at a time. Different people
-- never wait for each other (the lock key includes the user id). The lock is released automatically at commit.
-- The function's signature, return type and grants are unchanged, so this is safe to run while the old code is live.

create or replace function public.enqueue_attempt(
  p_user_id uuid,
  p_problem_id text,
  p_language text,
  p_code text,
  p_verdict text,
  p_passed integer,
  p_total integer
)
returns table (id uuid)
language plpgsql
security definer set search_path = public
as $$
declare
  new_id uuid := gen_random_uuid();
  minute_count integer;
  day_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('enqueue:' || p_user_id::text, 0));

  select count(*) into minute_count
    from public.attempts a
   where a.user_id = p_user_id
     and a.created_at >= now() - interval '1 minute'
     and (a.verified or a.status in ('queued', 'sending', 'checking', 'failed'));

  select count(*) into day_count
    from public.attempts a
   where a.user_id = p_user_id
     and a.created_at >= now() - interval '1 day'
     and (a.verified or a.status in ('queued', 'sending', 'checking', 'failed'));

  if minute_count >= 8 then
    raise exception using errcode = 'P0001', message = 'Submission limit: 8 submissions per minute.';
  end if;
  if day_count >= 200 then
    raise exception using errcode = 'P0001', message = 'Submission limit: 200 submissions per day.';
  end if;

  insert into public.attempts (
    id, user_id, problem_id, language, code, verdict, passed, total,
    status, verified, created_at
  )
  values (
    new_id, p_user_id, p_problem_id, p_language, p_code, p_verdict,
    p_passed, p_total, 'queued', false, now()
  );

  return query select new_id;
end;
$$;

revoke all on function public.enqueue_attempt(uuid, text, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.enqueue_attempt(uuid, text, text, text, text, integer, integer) to service_role;
