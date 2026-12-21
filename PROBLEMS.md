# The problem catalog

Problems live in the database (tables `problems` and `problem_versions`), not only in `src/judge/data/problems.ts`.
This is step 2.1. **Setting problems up from a browser comes later (step 2.5); until then changes are made in the
Supabase SQL editor as shown below.**

## How it fits together

- `problems`: one row per problem (stable `id`, `code`, `status`: draft, published or archived, and `current_version`).
- `problem_versions`: the content (statement, limits, languages, starter code, the public tests). **A published version never changes.**
  To correct a problem you publish a new version; old versions stay, so a past verdict can always be tied to exactly what it was judged against.
- `published_problems` (a view): one row per published problem with its live version. This is what the API and the worker read.
- Hidden tests are **not** here. They stay in `hidden_tests` (service role only) until step 2.4.
- Browsers can read published problems and nothing else. They cannot read drafts or archived problems, and cannot write.

The worker and the API read the catalog through `src/judge/catalog/problemCatalog.ts`, which falls back to the built-in problems:

| The database says | What is judged |
|---|---|
| a published problem | the database version (it wins over a built-in one with the same id) |
| the problem exists but is a draft or archived | **nothing**: it cannot be judged, even though a built-in copy exists |
| it has no such problem at all | the built-in problem (this is the state before the seed is applied) |
| it cannot be read, or the row is malformed | the last answer from the database for up to 15 minutes, otherwise the built-in one; a problem it was seen taking down stays down |

Answers are reused for 30 s (10 s for "not judgeable" and "built-in"), so a publish or a takedown takes effect within about half a minute.
Every verdict records which version it was judged against (`problemVersion` in `attempt_judgements.judge_info`; `null` means the built-in fallback).

## Rollout

1. In the Supabase SQL editor run `0019_problem_catalog.sql`, then `0020_seed_problems.sql`. Both are safe while the old code is live (nothing existing changes), and 0020 can be run again without effect.
   They need PostgreSQL 15 or newer (every current Supabase project).
2. Deploy the API and redeploy the worker. A deploy that comes *before* the migrations still works (everything falls back to the built-in problems).
3. Check: `select id, version from public.published_problems order by code;` shows 15 rows, all version 1.

**Until step 2.2 the website still shows the built-in problems.** A change you make in the database is judged on the server but not yet shown in the editor,
so do not change a live problem's statement, limits or tests yet unless you also change the built-in copy.

## Changing problems by hand (SQL editor)

These statements are tested (`tests/db/catalog.test.ts`). Replace `gcd` with the problem id.

Correct a problem (new version):

```sql
-- 1. Copy the live version into a draft (nobody sees a draft).
insert into public.problem_versions (problem_id, version, title, difficulty, tags, time_limit_ms, memory_mb, statement, input_spec, output_spec, hint, mode, compare, entry_function, languages, starters, public_tests)
select problem_id, version + 1, title, difficulty, tags, time_limit_ms, memory_mb, statement, input_spec, output_spec, hint, mode, compare, entry_function, languages, starters, public_tests
  from public.problem_versions
 where problem_id = 'gcd' and version = (select current_version from public.problems where id = 'gcd');

-- 2. Edit the draft (only possible while published_at is null). Use the new version number.
update public.problem_versions set statement = 'The corrected statement'
 where problem_id = 'gcd' and version = 2 and published_at is null;

-- 3. Publish it: from now on it can never change.
update public.problem_versions set published_at = now() where problem_id = 'gcd' and version = 2;

-- 4. Make it live.
update public.problems set current_version = 2 where id = 'gcd';
```

Take a problem down, and bring it back:

```sql
update public.problems set status = 'archived' where id = 'gcd';   -- no longer judged or listed
update public.problems set status = 'published' where id = 'gcd';  -- back, at its recorded version
```

Roll back to an older published version: `update public.problems set current_version = 1 where id = 'gcd';`

Things the database refuses (on purpose): editing or deleting a published version, making a draft version live, publishing a problem that has no
published version, deleting a problem that has one (archive it instead), and any write from a browser.

If you change a problem's **public tests**, remember the hidden tests are separate and are not versioned yet; make sure they still agree.

## Changing the built-in problems

`src/judge/data/problems.ts` is now the fallback and the source of the seed. After editing it run `npm run seed:problems`; a test fails if
`0020_seed_problems.sql` and the source disagree. An already-applied seed is not applied again, so a change to a live problem is a new version in the database, not a re-seed.
