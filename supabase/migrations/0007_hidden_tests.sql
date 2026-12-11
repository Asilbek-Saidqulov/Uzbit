-- Hidden tests are readable only by the Supabase service role used by api/submit.ts.
create table if not exists public.hidden_tests (
  problem_id text primary key,
  tests jsonb not null check (jsonb_typeof(tests) = 'array')
);

alter table public.hidden_tests enable row level security;

-- No policies are defined intentionally: anon and authenticated roles cannot access this table.
comment on table public.hidden_tests is 'Server-only hidden test cases for rated problems. Service role only.';
