-- Phase 1.5: reproducibility and rejudge.
--
-- Until now an attempt kept only its final verdict and the index of the first failing test. After a test was fixed
-- there was no way to know what a past verdict meant, or to judge it again.
--
-- attempt_judgements is an append-only log: every time an attempt is judged (first time or rejudge) one row is added
-- with the per-test results, a hash of the exact test set used, and what judge ran it. The attempts row keeps the
-- CURRENT result, as before. The log is readable only by the server.
--
-- Rejudge keeps the old verdict (and so the person's rating) in place until the new result arrives, and if the
-- rejudge itself cannot be completed (judge down, problem missing) the old result is put back untouched.

alter table public.attempts
  add column if not exists test_set_hash text,
  add column if not exists judge_info jsonb,
  add column if not exists judged_at timestamptz,
  add column if not exists rejudging boolean not null default false,
  add column if not exists status_before_rejudge text;

create table if not exists public.attempt_judgements (
  id bigint generated always as identity primary key,
  attempt_id uuid not null references public.attempts(id) on delete cascade,
  created_at timestamptz not null default now(),
  reason text not null check (reason in ('initial', 'rejudge')),
  worker text,
  status text not null check (status in ('judged', 'failed')),
  verdict text not null,
  passed integer not null,
  total integer not null,
  max_time_ms integer not null,
  message text not null default '',
  -- sha256 of the exact tests (examples then hidden, input and output) this result was judged against
  test_set_hash text,
  -- what ran it: judge backend and version, language id, the limits applied, the worker and its build
  judge_info jsonb,
  -- one entry per test: [{ "n": 1, "hidden": false, "verdict": "accepted", "timeMs": 12 }, ...]. Never inputs or outputs.
  results jsonb,
  -- false when a rejudge could not finish and the previous result was kept
  applied boolean not null
);
create index if not exists attempt_judgements_attempt_idx on public.attempt_judgements (attempt_id, id);

alter table public.attempt_judgements enable row level security;
revoke all on public.attempt_judgements from anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Saving a result. complete_attempt_v2 adds the new fields; the old complete_attempt stays and calls it, so a worker
-- built before this migration keeps working (its results are logged without per-test details).
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.complete_attempt_v2(
  p_id uuid,
  p_worker text,
  p_status text,
  p_verdict text,
  p_passed integer,
  p_total integer,
  p_max_time_ms integer,
  p_message text,
  p_results jsonb,
  p_test_set_hash text,
  p_judge_info jsonb
)
returns boolean
language plpgsql
security definer set search_path = public
as $$
declare
  a public.attempts%rowtype;
  v_reason text;
  v_results jsonb := case when jsonb_typeof(p_results) = 'array' then p_results else null end;
begin
  if p_status not in ('judged', 'failed') then
    raise exception 'complete_attempt: status must be judged or failed, got %', p_status;
  end if;
  if p_status = 'judged' and p_verdict not in ('accepted', 'wrong_answer', 'runtime_error', 'compile_error', 'time_limit', 'memory_limit') then
    raise exception 'complete_attempt: % is not a verdict that can be saved as judged', p_verdict;
  end if;

  select * into a
    from public.attempts
   where id = p_id
     and status in ('sending', 'checking')
     and claimed_by is not distinct from p_worker
   for update;
  if not found then
    return false;
  end if;

  v_reason := case when a.rejudging then 'rejudge' else 'initial' end;

  -- A rejudge that could not be completed must not destroy the result it was meant to double-check.
  if a.rejudging and p_status = 'failed' then
    insert into public.attempt_judgements (attempt_id, reason, worker, status, verdict, passed, total, max_time_ms, message, test_set_hash, judge_info, results, applied)
    values (p_id, v_reason, p_worker, 'failed', 'unavailable', greatest(coalesce(p_passed, 0), 0), greatest(coalesce(p_total, 0), 0),
            greatest(coalesce(p_max_time_ms, 0), 0), left(coalesce(p_message, ''), 500), p_test_set_hash, p_judge_info, v_results, false);
    update public.attempts
       set status = coalesce(a.status_before_rejudge, 'judged'),
           rejudging = false,
           status_before_rejudge = null,
           lease_until = null,
           claimed_by = null,
           priority = 0
     where id = p_id;
    return true;
  end if;

  insert into public.attempt_judgements (attempt_id, reason, worker, status, verdict, passed, total, max_time_ms, message, test_set_hash, judge_info, results, applied)
  values (p_id, v_reason, p_worker, p_status, case when p_status = 'judged' then p_verdict else 'unavailable' end,
          greatest(coalesce(p_passed, 0), 0), greatest(coalesce(p_total, 0), 0), greatest(coalesce(p_max_time_ms, 0), 0),
          left(coalesce(p_message, ''), 500), p_test_set_hash, p_judge_info, v_results, true);

  update public.attempts
     set status = p_status,
         verdict = case when p_status = 'judged' then p_verdict else 'unavailable' end,
         passed = greatest(coalesce(p_passed, 0), 0),
         total = greatest(coalesce(p_total, 0), 0),
         max_time_ms = greatest(coalesce(p_max_time_ms, 0), 0),
         message = left(coalesce(p_message, ''), 500),
         lease_until = null,
         verified = (p_status = 'judged'),
         test_set_hash = p_test_set_hash,
         judge_info = p_judge_info,
         judged_at = now(),
         rejudging = false,
         status_before_rejudge = null,
         priority = 0
   where id = p_id;
  return true;
end;
$$;

create or replace function public.complete_attempt(
  p_id uuid,
  p_worker text,
  p_status text,
  p_verdict text,
  p_passed integer,
  p_total integer,
  p_max_time_ms integer,
  p_message text
)
returns boolean
language sql
security definer set search_path = public
as $$
  select public.complete_attempt_v2(p_id, p_worker, p_status, p_verdict, p_passed, p_total, p_max_time_ms, p_message, null, null, null);
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Rejudge. Server-only: run these from the SQL editor or `npm run rejudge`.
-- Rejudged work runs at priority -1, so people's new submissions always go first.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.rejudge_attempt(p_id uuid)
returns boolean
language plpgsql
security definer set search_path = public
as $$
declare ok boolean;
begin
  update public.attempts
     set status_before_rejudge = status,
         status = 'queued',
         rejudging = true,
         priority = -1,
         retry_count = 0,
         lease_until = null,
         claimed_by = null
   where id = p_id
     and status in ('judged', 'failed')
     and not rejudging
  returning true into ok;
  return coalesce(ok, false);
end;
$$;

-- Rejudges every finished attempt of a problem (optionally only those with one of the given verdicts). Returns how many.
create or replace function public.rejudge_problem(p_problem_id text, p_verdicts text[] default null)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare n integer;
begin
  with moved as (
    update public.attempts
       set status_before_rejudge = status,
           status = 'queued',
           rejudging = true,
           priority = -1,
           retry_count = 0,
           lease_until = null,
           claimed_by = null
     where problem_id = p_problem_id
       and status in ('judged', 'failed')
       and not rejudging
       and (p_verdicts is null or verdict = any (p_verdicts))
    returning 1
  )
  select count(*)::integer into n from moved;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- The queue reaper (inside claim_next_submission) must also respect rejudges: a rejudge that runs out of retries puts
-- the previous result back instead of failing the attempt. Everything else in this function is unchanged from 0011.
-- ---------------------------------------------------------------------------------------------------------------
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
  with expired as (
    select a.id
      from public.attempts a
     where a.status in ('sending', 'checking')
       and (a.lease_until is null or a.lease_until < now())
     for update skip locked
  )
  update public.attempts t
     set status = case when t.retry_count < 3 then 'queued'
                       when t.rejudging then coalesce(t.status_before_rejudge, 'judged')
                       else 'failed' end,
         verdict = case when t.rejudging then t.verdict else 'unavailable' end,
         message = case when t.rejudging then t.message
                        when t.retry_count < 3 then 'Retrying after the judge stopped responding.'
                        else 'The judge stopped responding. Nothing was recorded; submit again.' end,
         rejudging = case when t.retry_count < 3 then t.rejudging else false end,
         status_before_rejudge = case when t.retry_count < 3 then t.status_before_rejudge else null end,
         priority = case when t.retry_count < 3 then t.priority else 0 end,
         lease_until = null,
         claimed_by = null,
         retry_count = t.retry_count + 1
    from expired e
   where t.id = e.id;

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
      continue;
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

-- ---------------------------------------------------------------------------------------------------------------
-- Queue position: rejudges run last, so they must not make anyone's real submission look further back in the line.
-- ---------------------------------------------------------------------------------------------------------------
create or replace view public.submission_feed as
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
           and b.priority >= a.priority
           and b.queue_seq <= a.queue_seq
      ), 0)
    else 0
  end as queue_position,
  coalesce(a.user_id = auth.uid(), false) as is_mine
from public.attempts a
left join public.profiles p on p.id = a.user_id
order by a.created_at desc
limit 100;

grant select on public.submission_feed to anon, authenticated;

-- Server-only, like the other worker functions.
revoke all on function public.complete_attempt_v2(uuid, text, text, text, integer, integer, integer, text, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.complete_attempt_v2(uuid, text, text, text, integer, integer, integer, text, jsonb, text, jsonb) to service_role;
revoke all on function public.complete_attempt(uuid, text, text, text, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.complete_attempt(uuid, text, text, text, integer, integer, integer, text) to service_role;
revoke all on function public.rejudge_attempt(uuid) from public, anon, authenticated;
grant execute on function public.rejudge_attempt(uuid) to service_role;
revoke all on function public.rejudge_problem(text, text[]) from public, anon, authenticated;
grant execute on function public.rejudge_problem(text, text[]) to service_role;
revoke all on function public.claim_next_submission(text, integer) from public, anon, authenticated;
grant execute on function public.claim_next_submission(text, integer) to service_role;
