-- The public submission feed no longer carries user_id (that was an information leak), but the Submissions panel
-- still needs to know which rows are the signed-in person's own.
--
-- is_mine answers exactly that and nothing more: it is true for your own rows, false for everyone else's, and false for
-- visitors who are not signed in. It reveals nothing about who owns the other rows.
--
-- A column can only be added at the end of an existing view, so the rest of the definition is unchanged.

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
