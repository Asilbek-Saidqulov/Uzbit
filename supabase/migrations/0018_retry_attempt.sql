-- Phase 1 finish: a submission the judge could not run is retried, not failed.
--
-- Until now, when Judge0 was busy, slow or down for one batch, the worker saved the submission as "unavailable":
-- the person had to submit again. Now the worker hands the job back with retry_attempt, and the job goes to the
-- back of nobody: it keeps its place in the queue and is judged as soon as the judge is back.
--
-- Same rules as the queue reaper inside claim_next_submission, so there is one story about retries:
--   * a job is retried up to 3 times (retry_count 0, 1, 2 -> requeued); the 4th failure fails it as "unavailable",
--     which counts for nothing and never costs a rating point;
--   * a rejudge that runs out of retries puts the previous result back instead of failing the attempt;
--   * fenced like every worker write: only the worker that holds the job can retry it ('lost' otherwise).
--
-- Returns 'requeued', 'failed' (retries used up) or 'lost' (the job is no longer this worker's).
-- Safe to run while the old worker is live: nothing existing changes. A worker built before this migration never calls it.

create or replace function public.retry_attempt(p_id uuid, p_worker text, p_message text default null)
returns text
language plpgsql
security definer set search_path = public
as $$
declare
  tries integer;
begin
  select a.retry_count into tries
    from public.attempts a
   where a.id = p_id
     and a.status in ('sending', 'checking')
     and a.claimed_by is not distinct from p_worker
   for update;

  if not found then
    return 'lost';
  end if;

  update public.attempts t
     set status = case when tries < 3 then 'queued'
                       when t.rejudging then coalesce(t.status_before_rejudge, 'judged')
                       else 'failed' end,
         verdict = case when t.rejudging then t.verdict else 'unavailable' end,
         message = case when t.rejudging then t.message
                        when tries < 3 then 'The judge was busy or unreachable. Trying again automatically.'
                        else left(coalesce(nullif(p_message, ''), 'The judge could not be reached. Nothing was recorded; submit again.'), 500) end,
         rejudging = case when tries < 3 then t.rejudging else false end,
         status_before_rejudge = case when tries < 3 then t.status_before_rejudge else null end,
         priority = case when tries < 3 then t.priority else 0 end,
         lease_until = null,
         claimed_by = null,
         retry_count = t.retry_count + 1
   where t.id = p_id;

  return case when tries < 3 then 'requeued' else 'failed' end;
end;
$$;

revoke all on function public.retry_attempt(uuid, text, text) from public, anon, authenticated;
grant execute on function public.retry_attempt(uuid, text, text) to service_role;
