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

The browser works out **your own** numbers straight away, from your attempts and lessons.
The database works out **public** numbers (the profile page) from the same rows, using triggers, so
nobody can write a rating directly. `profiles` can be updated only in `display_name`; `public_profiles`
is read-only.

## What is not protected yet

Judging runs in the browser, and a signed-in user can insert any attempt row, including a fake "accepted".
So **rating can still be faked by someone who goes around the app.** Lesson XP can be faked the same way.
Do not rank people or give prizes on these numbers until solves are verified on a server
(the next step). That step changes only where verdicts come from; the rules above stay the same.

Smaller things to know:

- The browser keeps your last 300 attempts; the database keeps all of them. Someone with more than 300
  attempts could see a slightly lower number on their dashboard than on their profile.
- The 15 problems' tests are part of the website the browser downloads, so they can be read.

## When you add a problem

1. Add it to the catalog as usual.
2. Add a row to `problem_points` (new migration, or re-run the insert in 0003). The test
   `scoring.migration.test.ts` fails until the catalog and the table match.
3. Look at whether `TIERS` still make sense.
