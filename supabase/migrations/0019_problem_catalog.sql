-- Step 2.1: problems live in the database.
--
-- Until now a problem existed in TypeScript files (statement, limits, starter code, example tests), in the
-- service-role-only hidden_tests table, and in problem_points. This migration adds the home for the first of those,
-- so that problems can be added and corrected without a deploy. Nothing reads these tables yet except the API and the
-- worker (which fall back to the built-in problems when a problem is not here), and the seed that fills them is the
-- next migration. Safe to run while the old code is live: nothing existing changes.
--
-- Two tables:
--   problems          one row per problem: its stable id and code, and which version is live.
--   problem_versions  the content. A version is a draft until it is published; a PUBLISHED VERSION NEVER CHANGES.
--                     To correct a problem, publish a new version. Old versions stay, so a past verdict can always be
--                     tied to exactly what it was judged against.
--
-- Hidden tests stay in hidden_tests for now (service role only). Browsers see only published problems.

-- 1. Tables --------------------------------------------------------------------

create table if not exists public.problems (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  code text not null unique check (char_length(code) between 1 and 24),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  -- The version people see and are judged against. Always a published version of this problem.
  current_version integer check (current_version is null or current_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.problem_versions (
  problem_id text not null references public.problems (id) on delete cascade,
  version integer not null check (version > 0),
  title text not null check (char_length(title) between 1 and 120),
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  time_limit_ms integer not null check (time_limit_ms between 100 and 20000),
  memory_mb integer not null check (memory_mb between 1 and 1024),
  statement text not null check (char_length(statement) between 1 and 20000),
  input_spec text not null check (char_length(input_spec) <= 5000),
  output_spec text not null check (char_length(output_spec) <= 5000),
  hint text not null default '' check (char_length(hint) <= 5000),
  mode text not null check (mode in ('stdio', 'function')),
  -- How output is compared (see src/judge/engine/compare.ts). Null means the default for the mode.
  compare jsonb check (compare is null or jsonb_typeof(compare) = 'object'),
  entry_function text,
  languages text[] not null check (cardinality(languages) > 0 and languages <@ array['python', 'javascript', 'typescript', 'cpp', 'rust']::text[]),
  starters jsonb not null default '{}'::jsonb check (jsonb_typeof(starters) = 'object'),
  -- The tests shown with the statement (and judged). Hidden tests are NOT here.
  public_tests jsonb not null default '[]'::jsonb check (jsonb_typeof(public_tests) = 'array'),
  created_at timestamptz not null default now(),
  -- Null while a draft. Once set, the row can never change or be deleted.
  published_at timestamptz,
  primary key (problem_id, version),
  check (mode <> 'function' or entry_function is not null)
);

-- 2. Rules ---------------------------------------------------------------------

-- A published version is history: no edits, no un-publishing, no deleting (this also stops deleting a problem that
-- has a published version; archive it instead).
create or replace function public.problem_versions_guard()
returns trigger
language plpgsql
as $$
begin
  if old.published_at is not null then
    if tg_op = 'DELETE' then
      raise exception using errcode = 'P0001', message = 'A published problem version cannot be deleted. Archive the problem instead.';
    end if;
    raise exception using errcode = 'P0001', message = 'A published problem version cannot be changed. Publish a new version instead.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists problem_versions_guard on public.problem_versions;
create trigger problem_versions_guard
  before update or delete on public.problem_versions
  for each row execute function public.problem_versions_guard();

-- The live version must be a published version of the same problem, and a published problem must have one.
create or replace function public.problems_guard()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  if new.current_version is not null and not exists (
    select 1 from public.problem_versions v
     where v.problem_id = new.id and v.version = new.current_version and v.published_at is not null
  ) then
    raise exception using errcode = 'P0001', message = format('Version %s of problem %s is not published.', new.current_version, new.id);
  end if;
  if new.status = 'published' and new.current_version is null then
    raise exception using errcode = 'P0001', message = format('Problem %s cannot be published without a published version.', new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists problems_guard on public.problems;
create trigger problems_guard
  before insert or update on public.problems
  for each row execute function public.problems_guard();

-- 3. Who can see what ----------------------------------------------------------
-- Browsers (anon and signed-in) can read published problems and their published versions, and nothing else:
-- no drafts, no archived problems, no writes. Only the service role (the API, the worker) and the database owner can write.

alter table public.problems enable row level security;
alter table public.problem_versions enable row level security;

revoke all on public.problems, public.problem_versions from anon, authenticated;
grant select on public.problems, public.problem_versions to anon, authenticated;

drop policy if exists "problems: read published" on public.problems;
create policy "problems: read published" on public.problems
  for select to anon, authenticated using (status = 'published');

drop policy if exists "problem_versions: read published" on public.problem_versions;
create policy "problem_versions: read published" on public.problem_versions
  for select to anon, authenticated
  using (published_at is not null and exists (select 1 from public.problems p where p.id = problem_id and p.status = 'published'));

-- 4. The catalog view ----------------------------------------------------------
-- One row per published problem, with its live version's content. This is what the API, the worker and (later) the
-- browser read. security_invoker makes it obey the same row level security as the tables (needs PostgreSQL 15 or newer,
-- which every current Supabase project has).

create or replace view public.published_problems
with (security_invoker = true) as
select
  p.id, p.code, v.version, v.title, v.difficulty, v.tags, v.time_limit_ms, v.memory_mb,
  v.statement, v.input_spec, v.output_spec, v.hint, v.mode, v.compare, v.entry_function,
  v.languages, v.starters, v.public_tests, v.published_at
from public.problems p
join public.problem_versions v on v.problem_id = p.id and v.version = p.current_version
where p.status = 'published' and v.published_at is not null;

revoke all on public.published_problems from anon, authenticated;
grant select on public.published_problems to anon, authenticated;

comment on table public.problems is 'One row per problem. current_version is the published version people are judged against.';
comment on table public.problem_versions is 'Problem content. A published version never changes; publish a new version to correct a problem.';
