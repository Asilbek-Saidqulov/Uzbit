# Load testing the judging pipeline

`npm run loadtest` drives the real queue, worker and Judge0 client with simulated people, against a **fake Judge0** whose
speed you choose. It answers: "can the queue, worker and database take N submissions a minute, and where does it break?"
It does **not** tell you how fast your real Judge0 compiles and runs code. Measure that separately (see the end).

```
createdb uzbit_test
export TEST_DATABASE_URL=postgres://user:pw@localhost:5432/uzbit_test     # the name must contain "test": the schema is wiped
npm run loadtest -- --users 100 --phases 60x120,600x30
```

`--phases` is a list of `submissions-per-minute x seconds`. The first phase is "sustained", the rest are "burst".
The run ends with PASS/FAIL checks and exit code 0 or 1. All options are listed at the top of `scripts/loadtest.ts`;
`--outage-at 15 --outage-seconds 20` makes the fake Judge0 go down in the middle of the run. The worker is built by the
same code as production (`server/judgeGuard.ts`), so the run budget, breaker and polling are the real ones. Expect a
"p95 total" FAIL in an outage run: people do wait through an outage, and the check that matters is that nothing failed.

## What is real and what is not

| Real | Simulated or absent |
|---|---|
| Your migrations on real PostgreSQL, the enqueue function and its limits | Judge0 itself (`--judge-slots`, `--run-ms`) |
| Claim, lease, fencing SQL; the worker; job processing | The network to Supabase (`--db-ms` adds a fixed delay) |
| The Judge0 batch + poll client (`server/judge0Backend.ts`) | Vercel, Supabase Auth, PostgREST, Supabase Realtime |
| Simulated browsers polling for status the way the page does | CPU contention: everything shares one machine |

## Results (one machine: 1 vCPU, local PostgreSQL 16, 100 simulated people unless noted)

Capacity and speed:

| Scenario | Load | p95 total wait | Outcome |
|---|---|---|---|
| Fake Judge0 8 slots x 300 ms, worker concurrency 4 | 60/min | 3.1 s | fine |
| same | burst 600/min for 20 s | 81 s | drains 85 s later: **Judge0 capacity (about 114/min) is the limit** |
| Judge0 64 slots, concurrency 4 | burst 600/min | 6.1 s | drains 7 s later: **worker concurrency is now the limit** |
| Judge0 64 slots, concurrency 16 | burst 600/min | 1.0 s | keeps up |
| Instant Judge0, concurrency 96, 1000 people | 3000/min (50/s) | 0.6 s | queue and database are not the limit |

The queue, the claim SQL and the database are far from their limits at contest-scale load. What decides your capacity
is **Judge0 throughput**.

Protection (run budget, retry, circuit breaker; the last Phase 1 step). Each row says exactly what was compared:

| Scenario | Without | With the defaults |
|---|---|---|
| Worker concurrency **48** on a Judge0 that can do 114/min, burst 900/min | The previous worker (measured before this step): **83% of finished jobs failed** as "unavailable", about 50 Judge0 requests per submission | **0 failed**: 369 of 369 judged, all correct. 5.3 requests per submission. Throughput held at the judge's limit (116/min); the rest waited in the queue, in order |
| Judge0 down for 20 s in the middle of 120/min traffic | Retry on, **breaker off** (measured): 38 of 96 submissions failed; 152 hand-backs in a tight loop, each a wasted request | **0 failed**: 110 of 110 judged. 5 hand-backs, 9 requests refused by the dead judge. People waited through the outage (p95 36 s); the queue was empty 20 s after the last arrival |

The previous worker had no retry at all in the outage case: it saved a submission as unavailable at the first failed
batch, so it would have failed everything it picked up while the judge was down (not re-measured, since it no longer
exists). Reproduce the "breaker off" column with `--breaker off`, and the outage with `--outage-at 15 --outage-seconds 20`
(100 people, `--phases 120x50 --judge-slots 16`).

## Sizing

One submission is up to 20 test runs. Judge0 handles `slots` runs at a time, each taking `runSeconds`.

- Judge0 capacity: `60 x slots / (tests x runSeconds)` submissions per minute. More workers or a bigger
  `WORKER_CONCURRENCY` cannot go beyond it; extra submissions wait in the queue, in order, and nothing is lost.
- **`JUDGE0_MAX_RUNS`** is what keeps batches inside the 20 s deadline. When the budget is full, the last batch sent
  finishes after about `JUDGE0_MAX_RUNS x runSeconds / slots` seconds. Keep that under about 10, so
  `JUDGE0_MAX_RUNS <= 10 x slots / runSeconds`. The default of 64 suits a Judge0 that does at least 7 runs a second
  (for example 8 slots at 1 s per run). For a slower one (say 2 slots, 1 s per run: 2 runs a second) use about 20.
  If the budget is too big for your judge you will see `job_retry` lines with "did not finish within the time allowed",
  and the breaker may open; lower it.
- `WORKER_CONCURRENCY` should be roughly `judge runs per second x seconds per submission`. Above that, the extra jobs
  are claimed and then wait for room in the budget, which is harmless but makes people wait inside the worker instead of
  the queue.

## Other numbers worth knowing

- Judge0 requests per submission: about 2 when the judge keeps up (one create plus a poll or two), about 5 when it is
  saturated (polling slows down while a batch takes long). Before the protection it reached 50 when overloaded. On a
  per-request plan (RapidAPI) this is your cost multiplier.
- An idle worker still asks the database for work: roughly `concurrency / 2` calls per second at rest (4 slots: about 2/s).
- A person waits up to about 2 s before an idle worker notices a new submission (idle back-off is capped at 2 s).
- Status checks from browsers were cheap: about 1 ms each; 50 per second did not move any other number.

## Measure your real Judge0

The fake judge cannot tell you `slots` or `runSeconds`. To get them, time a real batch: submit one 14-test problem
through the worker while nothing else runs and note `ms` in the `job_done` log line (that is roughly
`tests x runSeconds / slots` plus poll delay), then submit 5 at once from different accounts and see how it grows.
C++ and Rust compile once per test on Judge0, so their `runSeconds` is much larger than Python's.
