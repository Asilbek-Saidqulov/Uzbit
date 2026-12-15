-- Phase 1.2: the judge worker writes through functions that check it still owns the job.
--
-- A worker whose lease ran out (it was slow, paused, or its machine froze) may wake up after another worker has been
-- given the same job. Plain UPDATEs from it would overwrite the new owner's result. These functions only act when the
-- job is still claimed by the calling worker, and they return false otherwise, so the late worker just drops its result.
--
-- complete_attempt is also the only place that sets verified = true, and it refuses to do so for anything but a real
-- verdict, so "the judge was unavailable" can never be saved as a solve or a failure.

-- sending -> checking, once the judge has accepted the batch.
create or replace function public.mark_attempt_checking(p_id uuid, p_worker text)
returns boolean
language plpgsql
security definer set search_path = public
as $$
declare ok boolean;
begin
  update public.attempts
     set status = 'checking'
   where id = p_id
     and status = 'sending'
     and claimed_by is not distinct from p_worker
  returning true into ok;
  return coalesce(ok, false);
end;
$$;

-- Saves the final result. p_status 'judged' needs a real verdict; 'failed' always saves verdict 'unavailable' and is never verified.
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
language plpgsql
security definer set search_path = public
as $$
declare ok boolean;
begin
  if p_status not in ('judged', 'failed') then
    raise exception 'complete_attempt: status must be judged or failed, got %', p_status;
  end if;
  if p_status = 'judged' and p_verdict not in ('accepted', 'wrong_answer', 'runtime_error', 'compile_error', 'time_limit', 'memory_limit') then
    raise exception 'complete_attempt: % is not a verdict that can be saved as judged', p_verdict;
  end if;

  update public.attempts
     set status = p_status,
         verdict = case when p_status = 'judged' then p_verdict else 'unavailable' end,
         passed = greatest(coalesce(p_passed, 0), 0),
         total = greatest(coalesce(p_total, 0), 0),
         max_time_ms = greatest(coalesce(p_max_time_ms, 0), 0),
         message = left(coalesce(p_message, ''), 500),
         lease_until = null,
         verified = (p_status = 'judged')
   where id = p_id
     and status in ('sending', 'checking')
     and claimed_by is not distinct from p_worker
  returning true into ok;
  return coalesce(ok, false);
end;
$$;

-- Gives a job back untouched (worker shutting down). It keeps its place in the queue and is not counted as a retry.
create or replace function public.release_attempt(p_id uuid, p_worker text)
returns boolean
language plpgsql
security definer set search_path = public
as $$
declare ok boolean;
begin
  update public.attempts
     set status = 'queued',
         lease_until = null,
         claimed_by = null
   where id = p_id
     and status in ('sending', 'checking')
     and claimed_by is not distinct from p_worker
  returning true into ok;
  return coalesce(ok, false);
end;
$$;

revoke all on function public.mark_attempt_checking(uuid, text) from public, anon, authenticated;
revoke all on function public.complete_attempt(uuid, text, text, text, integer, integer, integer, text) from public, anon, authenticated;
revoke all on function public.release_attempt(uuid, text) from public, anon, authenticated;
grant execute on function public.mark_attempt_checking(uuid, text) to service_role;
grant execute on function public.complete_attempt(uuid, text, text, text, integer, integer, integer, text) to service_role;
grant execute on function public.release_attempt(uuid, text) to service_role;
