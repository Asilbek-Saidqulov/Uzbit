-- Uzbit: deterministic submission queue and live status feed.
alter table public.attempts
  add column if not exists status text not null default 'judged'
    check (status in ('queued', 'sending', 'checking', 'judged', 'failed')),
  add column if not exists max_time_ms integer not null default 0,
  add column if not exists message text not null default '',
  add column if not exists queue_seq bigint,
  add column if not exists lease_until timestamptz;

create sequence if not exists public.attempts_queue_seq;

alter table public.attempts
  alter column queue_seq set default nextval('public.attempts_queue_seq');

update public.attempts
   set queue_seq = nextval('public.attempts_queue_seq')
 where queue_seq is null;

alter table public.attempts
  alter column queue_seq set not null;

create unique index if not exists attempts_queue_seq_uidx
  on public.attempts (queue_seq);

create index if not exists attempts_queue_idx
  on public.attempts (status, queue_seq)
  where status in ('queued', 'sending', 'checking');

create or replace view public.submission_feed as
select
  a.id,
  a.user_id,
  coalesce(p.username, 'anonymous') as username,
  a.problem_id,
  a.language,
  a.status,
  a.verdict,
  a.passed,
  a.total,
  a.max_time_ms,
  a.verified,
  a.created_at,
  a.queue_seq,
  case
    when a.status in ('queued', 'sending', 'checking') then
      coalesce((
        select count(*)::integer
          from public.attempts b
         where b.status in ('queued', 'sending', 'checking')
           and b.queue_seq <= a.queue_seq
      ), 0)
    else 0
  end as queue_position
from public.attempts a
left join public.profiles p on p.id = a.user_id
order by a.created_at desc
limit 100;

grant select on public.submission_feed to anon, authenticated;

-- Atomically enqueues a rated submission and applies the per-user limits.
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

create or replace function public.claim_next_submission()
returns table (
  id uuid,
  user_id uuid,
  problem_id text,
  language text,
  code text,
  created_at timestamptz
)
language plpgsql
security definer set search_path = public
as $$
begin
  if not pg_try_advisory_xact_lock(90421001) then
    return;
  end if;

  update public.attempts
     set status = 'failed',
         verdict = 'unavailable',
         message = 'Judge lease expired.',
         lease_until = null
   where status in ('sending', 'checking')
     and lease_until is not null
     and lease_until < now();

  if exists (
    select 1
      from public.attempts
     where status in ('sending', 'checking')
       and (lease_until is null or lease_until >= now())
  ) then
    return;
  end if;

  return query
  with next_job as (
    select a.id
      from public.attempts a
     where a.status = 'queued'
     order by a.queue_seq asc, a.created_at asc
     limit 1
     for update skip locked
  )
  update public.attempts a
     set status = 'sending',
         lease_until = now() + interval '2 minutes'
    from next_job
   where a.id = next_job.id
  returning a.id, a.user_id, a.problem_id, a.language, a.code, a.created_at;
end;
$$;

revoke all on function public.claim_next_submission() from public, anon, authenticated;
grant execute on function public.claim_next_submission() to service_role;
