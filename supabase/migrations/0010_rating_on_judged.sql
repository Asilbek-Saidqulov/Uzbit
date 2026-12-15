-- Fix: ratings stopped updating when submissions moved to the queue (0006).
--
-- Since 0006 a submission is inserted as queued / unverified and only later UPDATED to its real verdict with
-- verified = true. The rating trigger from 0003 fires on insert and delete only, so a judged solve never reached
-- recompute_stats: rating, solved and xp stayed where they were.
--
-- This adds the missing update trigger. It fires only when the verdict or the verified flag really changes, so queue
-- bookkeeping (status, lease, retry count) costs nothing. Then it recomputes everyone to repair stats that were missed.

drop trigger if exists attempts_recompute_stats_on_update on public.attempts;
create trigger attempts_recompute_stats_on_update
  after update of verified, verdict on public.attempts
  for each row
  when (old.verified is distinct from new.verified or old.verdict is distinct from new.verdict)
  execute function public.recompute_stats_trigger();

select public.recompute_stats(id) from public.profiles;
