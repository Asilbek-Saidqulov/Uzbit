-- Phase 1.1: judge many submissions at once.
--
-- Until now claim_next_submission returned nothing while ANY attempt was sending or checking, so the whole platform
-- judged one submission at a time. This replaces it with a claim that lets any number of workers each hold a job.
--
--   * Fairness: one person may have at most p_per_user jobs running (default 2). Each person's OLDEST queued job is the
--     candidate, so someone with many queued submissions cannot push everyone else's work behind theirs.
--   * Safety: two workers claiming at the same instant never get the same job (row lock, skip locked), and cannot both
--     slip past a person's cap (a per-person advisory lock; a worker that loses the race simply tries the next person).
--   * Recovery: a job whose lease ran out goes back in the queue with its place kept, up to 3 times, then fails.
--     A job stuck in sending/checking with no lease at all counts as expired.
--   * priority: higher runs first. Everything is 0 today; contests will use it.
--   * Heartbeats are tied to the worker that claimed the job, so a worker that lost its lease cannot extend it.

alter table public.attempts
  add column if not exists priority smallint not null default 0,
  add column if not exists claimed_by text,
  add column if not exists claimed_at timestamptz;

create index if not exists attempts_claim_idx
  on public.attempts (priority desc, queue_seq)
  where status = 'queued';

create index if not exists attempts_running_idx
  on public.attempts (user_id)
  where status in ('sending', 'checking');

drop function if exists public.claim_next_submission();
drop function if exists public.heartbeat_lease(uuid);

create or replace function public.claim_next_submission(p_worker text default null, p_per_user integer default 2)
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
#variable_conflict use_column
declare
  cand record;
  running integer;
  job record;
begin
  -- 1. Put expired jobs back (or fail them after 3 retries). skip locked: never wait for another worker's transaction.
  with expired as (
    select a.id
      from public.attempts a
     where a.status in ('sending', 'checking')
       and (a.lease_until is null or a.lease_until < now())
     for update skip locked
  )
  update public.attempts t
     set status = case when t.retry_count < 3 then 'queued' else 'failed' end,
         verdict = 'unavailable',
         message = case when t.retry_count < 3 then 'Retrying after the judge stopped responding.'
                        else 'The judge stopped responding. Nothing was recorded; submit again.' end,
         lease_until = null,
         claimed_by = null,
         retry_count = t.retry_count + 1
    from expired e
   where t.id = e.id;

  -- 2. Each person's oldest queued job, best priority and oldest first.
  for cand in
    select c.id, c.user_id
      from (
        select distinct on (a.user_id) a.id, a.user_id, a.priority, a.queue_seq
          from public.attempts a
         where a.status = 'queued'
         order by a.user_id, a.priority desc, a.queue_seq asc
      ) c
     order by c.priority desc, c.queue_seq asc
     limit 50
  loop
    if not pg_try_advisory_xact_lock(hashtextextended('claim:' || cand.user_id::text, 0)) then
      continue;  -- another worker is claiming for this person right now
    end if;

    select count(*) into running
      from public.attempts r
     where r.user_id = cand.user_id
       and r.status in ('sending', 'checking');
    if running >= greatest(p_per_user, 1) then
      continue;
    end if;

    update public.attempts t
       set status = 'sending',
           lease_until = now() + interval '2 minutes',
           claimed_by = p_worker,
           claimed_at = now()
     where t.id = (select x.id from public.attempts x where x.id = cand.id and x.status = 'queued' for update skip locked)
    returning t.id, t.user_id, t.problem_id, t.language, t.code, t.created_at into job;

    if job.id is not null then
      return query select job.id, job.user_id, job.problem_id, job.language, job.code, job.created_at;
      return;
    end if;
  end loop;

  return;
end;
$$;

-- Extends the lease of a job this worker still holds. Returns false if the job is no longer this worker's.
create or replace function public.heartbeat_lease(p_id uuid, p_worker text default null)
returns boolean
language plpgsql
security definer set search_path = public
as $$
declare
  ok boolean;
begin
  update public.attempts
     set lease_until = now() + interval '2 minutes'
   where id = p_id
     and status in ('sending', 'checking')
     and (p_worker is null or claimed_by = p_worker)
  returning true into ok;
  return coalesce(ok, false);
end;
$$;

revoke all on function public.claim_next_submission(text, integer) from public, anon, authenticated;
grant execute on function public.claim_next_submission(text, integer) to service_role;
revoke all on function public.heartbeat_lease(uuid, text) from public, anon, authenticated;
grant execute on function public.heartbeat_lease(uuid, text) to service_role;
