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
The run ends with PASS/FAIL checks and exit code 0 or 1. `--help`-style option list: top of `scripts/loadtest.ts`.

## What is real and what is not

| Real | Simulated or absent |
|---|---|
| Your migrations on real PostgreSQL, the enqueue function and its limits | Judge0 itself (`--judge-slots`, `--run-ms`) |
| Claim, lease, fencing SQL; the worker; job processing | The network to Supabase (`--db-ms` adds a fixed delay) |
| The Judge0 batch + poll client (`server/judge0Backend.ts`) | Vercel, Supabase Auth, PostgREST, Supabase Realtime |
| Simulated browsers polling for status the way the page does | CPU contention: everything shares one machine |

## Results (one machine: 1 vCPU, local PostgreSQL 16, 100 simulated people unless noted)

| Scenario | Load | p95 total wait | Outcome |
|---|---|---|---|
| Fake Judge0 8 slots x 300 ms, worker concurrency 4 | 60/min | 3.1 s | fine |
| same | burst 600/min for 20 s | 81 s | drains 85 s later: **Judge0 capacity (about 114/min) is the limit** |
| Judge0 64 slots, concurrency 4 | burst 600/min | 6.1 s | drains 7 s later: **worker concurrency is now the limit** |
| Judge0 64 slots, concurrency 16 | burst 600/min | 1.0 s | keeps up |
| Instant Judge0, concurrency 96, 1000 people | 3000/min (50/s) | 0.6 s | queue and database are not the limit |
| Judge0 8 slots, concurrency **48** | burst 900/min | 108 s | **collapse: 83% of finished jobs failed as "unavailable"** |

Read together: the queue, the claim SQL and the database are far from their limits at contest-scale load. What decides
your capacity is **Judge0 throughput**, and the worker concurrency must be sized to it.

## The sizing rule

One submission is up to 20 test runs. Judge0 handles `slots` runs at a time, each taking `runSeconds`.

- Judge0 capacity: `60 x slots / (tests x runSeconds)` submissions per minute.
- The client gives up on a batch after 20 s (`JUDGE0_DEADLINE_MS`). Concurrent jobs share Judge0, so a job takes about
  `concurrency x tests x runSeconds / slots` seconds. **Keep that under about 10 s**, so
  `WORKER_CONCURRENCY <= 10 x slots / (tests x runSeconds)`.
- Above that, batches time out, the submission is saved as "unavailable" (counts for nothing, the person must resubmit),
  Judge0 keeps doing the abandoned runs, and every poll is a request your plan may bill. This is the collapse in the last row.

Raising `WORKER_CONCURRENCY` only helps while Judge0 has spare capacity.

## Other numbers worth knowing

- Judge0 requests per submission: about 2 when the judge keeps up (one create plus a poll or two), 5 when it is busy,
  50 in the collapse. On a per-request plan (RapidAPI) this is your cost multiplier.
- An idle worker still asks the database for work: roughly `concurrency / 2` calls per second at rest (4 slots: about 2/s).
- A person waits up to about 2 s before an idle worker notices a new submission (idle back-off is capped at 2 s).
- Status checks from browsers were cheap: about 1 ms each; 50 per second did not move any other number.

## Measure your real Judge0

The fake judge cannot tell you `slots` or `runSeconds`. To get them, time a real batch: submit one 14-test problem
through the worker while nothing else runs and note `ms` in the `job_done` log line (that is roughly
`tests x runSeconds / slots` plus poll delay), then submit 5 at once from different accounts and see how it grows.
C++ and Rust compile once per test on Judge0, so their `runSeconds` is much larger than Python's.
