# Rating, XP and usernames

How scoring works on Uzbit, and why. The rules live in `src/lib/scoring.ts` (browser) and
`supabase/migrations/0003_usernames_and_scores.sql` (database). A test fails if the two disagree.

## Two numbers

| | Comes from | Goes down? | Used for |
|---|---|---|---|
| **Rating** | Coding problems only | No | Ranking people against each other |
| **XP** | Rating plus lessons | No | Showing effort and progress |

Lessons earn XP but never rating. A lesson ends with a question that can be retried until it is right,
so it shows effort, not skill. If lessons counted toward rating, finishing every easy lesson could
outrank a strong coder, and nobody would trust the board.

## Points

- A problem is worth **10** (easy), **25** (medium) or **50** (hard).
- Only the **first accepted solution** counts. Solving it again, or in another language, adds nothing.
- Each failed try before that solution costs **1 point**: `wrong_answer`, `runtime_error`, `time_limit`.
  Compile errors and an unavailable runner are not held against anyone.
- The penalty never takes more than **30%** of the problem, so a solved problem is always worth something
  (at least 7, 18 or 35).
- A lesson gives **5 XP**, once.
- XP = rating + 5 × lessons finished.

## Tiers

Newcomer (0), Pupil (30), Specialist (90), Expert (180), Master (300). With 15 problems the most anyone can
earn is 370, so Master sits just under that. **Raise the tiers as problems are added** (`TIERS` in `scoring.ts`).

## Usernames

- 3 to 20 characters: lowercase letters, digits, single underscores. Starts with a letter, does not end with `_`.
- Unique, not case-sensitive. A short list of names is reserved (`admin`, `uzbit`, page names...).
- The first choice is free. After that, one change every 30 days.
- A public profile (`/u/<username>`) shows the username, tier, rating, XP, problems solved, lessons done and join month.
  Never an email, a real name or an id.

## Where each number comes from

The browser works out **your own** numbers straight away, from your verified attempts (the ones the server judged)
and your lessons. Practice runs on this device never count.
The database works out **public** numbers (the profile page) from the same verified rows, using triggers, so
nobody can write a rating directly. `profiles` can be updated only in `display_name`; `public_profiles`
is read-only.

## What is protected, and what is not

**Protected (once `SERVER_JUDGE.md` is set up):** rating comes only from attempts judged by the server (`/api/submit`) against
hidden tests that are not in the browser. The browser cannot write, change or delete attempts at all, so a fake
"accepted" cannot be inserted, and failed tries cannot be erased to win back points. Rate limits cap how fast anyone can submit.
If the server is not set up, Submit is a labelled practice run and earns nothing.

**Not protected:**

- **Lesson XP is still self-reported.** A user who writes to the progress table directly could inflate XP. Rating is not affected,
  so rank people by rating, not XP.
- **Hidden tests are finite.** Each problem has 8 to 13 hidden tests, checked against reference solutions. A determined person could
  still guess a few, so grow the lists over time, especially for popular problems.
- **Judging depends on Judge0.** If it is down, submissions are refused and nothing is recorded.

Smaller things to know:

- The browser keeps your last 300 attempts; the database keeps all of them. Someone with more than 300
  attempts could see a slightly lower number on their dashboard than on their profile.
- TypeScript cannot be rated yet, because the server has no TypeScript compiler. It still runs in the browser.

## When you add a problem

1. Add it to the catalog with its example tests only.
2. Add 8 or more hidden tests to `api/_data/hiddenTests.ts`, with expected answers from a reference solution.
3. Add a row to `problem_points` (new migration, or re-run the insert in 0003). `scoring.migration.test.ts` fails until the catalog
   and the table match, and `hiddenTests.test.ts` fails until the hidden tests exist.
4. Look at whether `TIERS` still make sense.
