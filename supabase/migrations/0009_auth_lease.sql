-- Step 0.4 + 0.5: ownership-safe feed, lease retry instead of fail, heartbeat support.

-- 1. Remove user_id from the anon-readable feed.
drop view if exists public.submission_feed;

create view public.submission_feed as
select
  a.id,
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

-- 2. Retry counter for expired leases.
alter table public.attempts
  add column if not exists retry_count integer not null default 0;

-- 3. On lease expiry: requeue (up to 3 tries) instead of permanently failing.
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

  -- Expired leases: retry or fail.
  update public.attempts
     set status = case when retry_count < 3 then 'queued' else 'failed' end,
         verdict = case when retry_count < 3 then 'unavailable' else 'unavailable' end,
         message = case when retry_count < 3 then 'Retrying after lease expiry.' else 'Judge lease expired after retries.' end,
         lease_until = null,
         retry_count = retry_count + 1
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

-- 4. Heartbeat: extend the lease while a job is still running.
create or replace function public.heartbeat_lease(p_id uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
begin
  update public.attempts
     set lease_until = now() + interval '2 minutes'
   where id = p_id
     and status in ('sending', 'checking')
     and lease_until is not null;
end;
$$;

revoke all on function public.heartbeat_lease(uuid) from public, anon, authenticated;
grant execute on function public.heartbeat_lease(uuid) to service_role;
