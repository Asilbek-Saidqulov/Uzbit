-- Phase 1.6: numbers that say whether judging is healthy.
--
-- queue_stats() is one cheap call the worker's health endpoint makes (and logs once a minute). It answers:
-- how many submissions wait, how long the oldest has waited, how many are being judged, how many rejudges are
-- queued, and how long recent submissions waited and took to judge.
--
-- Rejudges (priority below 0) are reported on their own: they run last on purpose, so they must not make the
-- queue look backed up. Server-only, like the other worker functions.

create index if not exists attempts_judged_at_idx
  on public.attempts (judged_at desc)
  where judged_at is not null;

create or replace function public.queue_stats()
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  live record;
  recent record;
begin
  select
    count(*) filter (where status = 'queued' and priority >= 0)::integer as queued,
    count(*) filter (where status in ('sending', 'checking'))::integer as running,
    count(*) filter (where status = 'queued' and priority < 0)::integer as rejudge_backlog,
    coalesce(floor(extract(epoch from now() - min(created_at) filter (where status = 'queued' and priority >= 0)))::integer, 0) as oldest_queued_age_s
  into live
  from public.attempts
  where status in ('queued', 'sending', 'checking');

  -- First-time judgings of the last 15 minutes. How long they waited before a worker took them, and how long judging took.
  select
    count(*)::integer as judged,
    count(*) filter (where j.status = 'failed')::integer as failed,
    percentile_cont(0.5) within group (order by extract(epoch from a.claimed_at - a.created_at)) as wait_p50,
    percentile_cont(0.95) within group (order by extract(epoch from a.claimed_at - a.created_at)) as wait_p95,
    percentile_cont(0.5) within group (order by extract(epoch from j.created_at - a.claimed_at)) as judge_p50,
    percentile_cont(0.95) within group (order by extract(epoch from j.created_at - a.claimed_at)) as judge_p95
  into recent
  from public.attempt_judgements j
  join public.attempts a on a.id = j.attempt_id
  where j.reason = 'initial'
    and j.created_at > now() - interval '15 minutes'
    and a.claimed_at is not null;

  return jsonb_build_object(
    'queued', live.queued,
    'running', live.running,
    'rejudgeBacklog', live.rejudge_backlog,
    'oldestQueuedAgeS', live.oldest_queued_age_s,
    'judged15m', recent.judged,
    'failed15m', recent.failed,
    'waitP50S', round(recent.wait_p50::numeric, 1),
    'waitP95S', round(recent.wait_p95::numeric, 1),
    'judgeP50S', round(recent.judge_p50::numeric, 1),
    'judgeP95S', round(recent.judge_p95::numeric, 1)
  );
end;
$$;

revoke all on function public.queue_stats() from public, anon, authenticated;
grant execute on function public.queue_stats() to service_role;
