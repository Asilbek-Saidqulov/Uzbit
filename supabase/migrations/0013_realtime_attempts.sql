-- Phase 1.4: let a signed-in browser be told when its own submission changes, instead of asking every second.
--
-- Supabase Realtime sends row changes only to people the table's row level security lets read that row. attempts
-- already has "read own" (0001), so each person receives only their own submissions. Nothing else is exposed or changed.
--
-- The guard makes this a no-op on a plain PostgreSQL (the test database), where the publication does not exist.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'attempts'
     ) then
    alter publication supabase_realtime add table public.attempts;
  end if;
end
$$;
