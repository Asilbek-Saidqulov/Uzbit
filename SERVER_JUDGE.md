# Rated submissions: setup

Submitting a solution while signed in now sends it to `/api/submit`. That function judges it on Judge0 against every
test, including hidden tests that never reach the browser, and saves the result itself. Only those saved results count
toward rating. See `RATING.md` for the scoring rules.

Without these settings the site still works: **Run** is unchanged, and **Submit** becomes a clearly labelled
practice run of the examples that earns no rating.

## 1. Run the migrations, in order

In the Supabase SQL editor, run `supabase/migrations/0003_usernames_and_scores.sql` (if you have not yet), then
`0004_verified_attempts.sql`.

**0004 resets everyone's rating to zero.** Everything saved before it came from the browser and cannot be trusted, so it is
kept as history but no longer counts. It also removes the browser's permission to write or delete attempts.

## 2. Set the server environment variables in Vercel

Project Settings, Environment Variables, then **redeploy** (changes only apply to new deployments).

| Name | What it is |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase, Project Settings, API: the secret key (`sb_secret_...`) or the older `service_role` key. **Secret.** Do not prefix with `VITE_`, do not commit it. |
| `JUDGE0_RAPIDAPI_KEY` | Your RapidAPI key. Already set if `/api/judge0` works. |
| `JUDGE0_RAPIDAPI_HOST` | For example `judge0-ce.p.rapidapi.com`. Already set if `/api/judge0` works. |

`/api/submit` reads the Supabase URL and anon key from `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. To use
different values on the server, set `SUPABASE_URL` and `SUPABASE_ANON_KEY`.

## 3. Check the Judge0 language ids

The server uses these Judge0 ids: **Python 92** (3.11), **JavaScript 93** (Node 18), **C++ 54**, **Rust 73**.
If your Judge0 does not have 92 or 93, submissions in that language will come back as "judge unavailable".

To see what yours has, open `https://<your host>/languages` with your RapidAPI key (or use the "Test endpoint" button on
the RapidAPI page), pick the Python and Node.js ids you want, and set `JUDGE0_LANG_PYTHON` and `JUDGE0_LANG_JAVASCRIPT`.
`JUDGE0_LANG_CPP` and `JUDGE0_LANG_RUST` work the same way.

TypeScript cannot be rated yet. It still runs in the browser.

## 4. Try it

1. Sign in and open a problem you have not solved.
2. Press **Submit** with a correct solution. The terminal should say `All tests passed`, then `+N rating`.
3. Open your Dashboard: the rating has gone up. Open your profile: it shows the same number.
4. Submit a wrong answer: you get `Wrong answer on test N of M`, with no test data shown.
5. Signed out, **Submit** says `Practice only: log in and submit to be judged on every test and earn rating`.

## Limits and costs

- One person can submit **8 times a minute and 200 times a day**. Change `RATE_LIMITS` in
  `src/judge/engine/serverJudge.ts`.
- Each submission is one batch of 10 to 15 runs on Judge0, and RapidAPI counts every poll as a request. Watch your plan's
  quota after launch.
- A submission that Judge0 could not run (it was down, slow, or rate limiting you) is **not** recorded and costs the learner nothing.

## Adding or changing tests

Example tests live with each problem (`src/judge/data/problems.ts` and `src/data/curriculumData.ts`) and are shown in
the browser. **Hidden tests live only in `api/_data/hiddenTests.ts`.** Never import that file from `src/`: a test fails if
anything in `src/` mentions it. Every problem needs at least 8 hidden tests and no more than 20 tests in total.
Work out each expected answer with a reference solution, not by hand, and avoid answers that depend on rounding ties.

## Known limits

- `/api/judge0` (the proxy for running C++ and Rust in the editor) is open to anyone and spends your RapidAPI quota.
  It does not affect ratings, but consider requiring sign-in on it.
- Lesson XP is still self-reported: a user who writes to the progress table directly could inflate XP (not rating).
- Memory limits (the `memoryMb` on each problem) are not enforced on the server yet. Time limits are.
