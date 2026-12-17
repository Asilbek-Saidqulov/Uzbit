# The judge worker

Judging no longer happens inside web requests. `api/submit.ts` only accepts a submission and puts it in the queue;
the **worker** (`server/main.ts`) takes jobs off the queue, runs them on Judge0, and saves the verdict.

```
browser ──POST /api/submit──▶ queue (attempts table) ◀── worker(s) ──▶ Judge0
        ◀──GET status poll───        ▲                       │
                                     └─────── verdict ◀──────┘
```

You can run as many workers as you like. The database hands each job to exactly one of them.

## Rolling it out (order matters)

The new `api/submit.ts` does not judge, so **a worker must be running before it goes live**. Otherwise submissions wait forever.

1. **Migrations.** In the Supabase SQL editor run, in order, `0010_rating_on_judged.sql`, `0011_parallel_claim.sql`, `0012_worker_fencing.sql`,
   `0013_realtime_attempts.sql` and `0014_feed_is_mine.sql`. They are safe to run while the old API is live.
   (0010 also repairs ratings that stopped updating since 0006. 0013 lets browsers receive their own submission's updates;
   0014 lets the Submissions panel tell which rows are yours without exposing anyone's user id.)
2. **Start one worker** (see below) and check its log shows `worker_started` and no `claim_error`.
3. **Deploy the API** (the new `api/submit.ts`). Submit a problem and watch the log show `job_claimed` then `job_done`.
4. The old API's judging code is gone, so rolling back the API means rolling back to a version that judges itself; stop the worker first.

## Running a worker

```
SUPABASE_URL=https://xxxx.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=sb_secret_... \
JUDGE0_URL=https://judge.example.com JUDGE0_AUTH_TOKEN=... \
npm run worker
```

| Variable | Default | Meaning |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | required | Database access. The service key is a secret; never put it in the browser or in git. |
| `JUDGE0_URL`, `JUDGE0_AUTH_TOKEN` | | A self-hosted Judge0 (preferred). |
| `JUDGE0_RAPIDAPI_HOST`, `JUDGE0_RAPIDAPI_KEY` | | Use RapidAPI instead, when `JUDGE0_URL` is not set. |
| `WORKER_CONCURRENCY` | 4 | Submissions this process judges at once. Keep it within what your Judge0 can run. |
| `WORKER_PER_USER` | 2 | Most submissions one person may have running at once, across all workers. |
| `WORKER_NAME` | host-pid | Shown in logs and stored on each job. |
| `WORKER_GRACE_MS` | 20000 | On SIGTERM, how long to let running jobs finish before handing them back. |
| `WORKER_HEARTBEAT_MS` | 30000 | How often a running job's 2 minute lease is extended. |
| `JUDGE0_POLL_MS`, `JUDGE0_DEADLINE_MS` | 400, 20000 | How often to ask Judge0 for results, and when to give up. |
| `PORT` | 3000 | Where the health endpoint listens. Render sets this itself. |
| `HEALTH_TOKEN` | none | Secret that unlocks the detailed health report (see Monitoring). Without it, only the status is shown. |
| `HEALTH_*` | see Monitoring | Optional tuning of when the worker calls itself degraded or unhealthy. |

Docker: `docker build -f Dockerfile.worker -t uzbit-worker .` then run it with the same variables.
Use a process manager that restarts it (Docker `--restart unless-stopped`, systemd, Fly, Railway...).

## Monitoring

The worker serves its own health on `PORT`:

| URL | Answers |
|---|---|
| `/healthz` (and `/`) | **200** when `ok` or `degraded`, **503** when `unhealthy`. Body: `{"status":"ok"}`. Works for GET and HEAD. |
| `/healthz?token=YOUR_HEALTH_TOKEN` | The same status plus the reasons, what each judging slot is doing, recent results, and the queue numbers. Without the right token nobody sees more than the status. |
| `/live` | 200 whenever the process is up. Use this one (not `/healthz`) for a host's own "restart if failing" check, so an outage elsewhere never restarts a working process. |

What the three states mean:

- **unhealthy** (503, needs a person): the database or its API has been unreachable for over a minute; a judging loop has stopped; one submission has been stuck over 5 minutes; the last 5 submissions all failed to judge or save; or a submission has waited over 10 minutes.
- **degraded** (200, worth a look): the oldest submission has waited over 2 minutes; 4 or more of the last 10 failed; the last few queue checks failed; or queue numbers are unavailable (database unreachable, or migration `0016` not applied).
- **ok**: none of the above. A worker that has just started is not judged for its first 30 seconds. A big rejudge backlog never counts against it, since rejudges run last on purpose.

### Setting up UptimeRobot

1. Set `HEALTH_TOKEN` on the Render service to a long random string (`openssl rand -hex 24`), and redeploy.
2. **Monitor 1, "is it broken":** type *HTTP(s)*, URL `https://YOUR-SERVICE.onrender.com/healthz`. It alerts on 503 (and on no answer).
3. **Monitor 2, "is it fully well" (optional):** type *Keyword*, same URL, keyword `"status":"ok"`, alert when the keyword does **not** exist. This also alerts on *degraded*.
4. Add an alert contact (email, Telegram...). Do not put the token in the monitor URL unless you want the details in the alert page; the plain URL is enough to alert.
5. To see why it alerted, open `https://YOUR-SERVICE.onrender.com/healthz?token=YOUR_HEALTH_TOKEN`; its `reasons` say what is wrong.

### Reading the numbers (the `queue` part of the detailed report, also logged once a minute as `queue_stats`)

`queued` real submissions waiting, `running` being judged, `rejudgeBacklog` rejudges waiting, `oldestQueuedAgeS` how long the oldest has waited. `waitP50S`/`waitP95S` show how long recent submissions waited for a worker (typical and slow) and `judgeP50S`/`judgeP95S` how long judging took. Rising wait with flat judge time means you need more worker capacity (`WORKER_CONCURRENCY`, more workers, a bigger Judge0). Rising judge time means Judge0 itself is slow.

### The log tells the same story

`health_changed` is logged once when the state changes (at `warn` or `error`, then `info` on recovery) with the reasons, so an outage is one clear line in Render's logs, not a thousand. Roll out: run `0016_queue_stats.sql`, then redeploy the worker. Before the migration the worker still runs; it just reports `degraded` ("queue numbers are unavailable") until you apply it.

## What happens when things go wrong

| Situation | Result |
|---|---|
| Worker killed or machine lost | Its lease (2 min) runs out; the job returns to the queue with its place kept and is retried up to 3 times, then saved as unavailable. |
| Worker told to stop (deploy, SIGTERM) | Running jobs get `WORKER_GRACE_MS` to finish; anything still running is handed back immediately, not counted as a retry. |
| A slow worker wakes up after its job was given to another | Its writes are refused (the database checks who holds the job). It drops its result. |
| Judge0 unreachable | The submission is saved as *unavailable*. It never counts toward rating, and the person can resubmit. |
| A problem has no hidden tests | Nothing is judged. The API answers 503 and the worker saves *unavailable*. A solution is never accepted on examples alone. |

## How the browser follows a submission

After posting, the page subscribes to Supabase Realtime for that one row (row level security means only its owner receives it),
so a verdict shows the moment the worker saves it. A slow poll (2.5 s while queued, which also gives the queue position, 5 s
while running) runs as a safety net, and if the channel fails to join or drops, polling speeds up to 0.9 s. Realtime
is an optimisation: with it unavailable everything still works.

## What is kept about every judging, and rejudging

Every time a submission is judged, one row is added to `attempt_judgements` (readable only by the server, never by browsers):

- what happened on **every test** (position, whether it is hidden, verdict, time), never the test's input or output;
- a **hash of the exact tests** used. Two results with the same hash used identical tests; a different hash means a test changed;
- what judged it: backend (RapidAPI or private), Judge0 version when it can be read, language id, the limits applied, the worker, and its build (`RENDER_GIT_COMMIT`).

The submission itself keeps showing its latest result, as before. To judge old submissions again, for example after fixing a wrong test:

```
npm run rejudge -- --problem ab-sum                              # only counts what it would do
npm run rejudge -- --problem ab-sum --yes                        # does it
npm run rejudge -- --problem ab-sum --verdicts wrong_answer --yes
npm run rejudge -- --attempt <submission-id> --yes
```

(Needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; or call `rejudge_attempt(id)` / `rejudge_problem(problem, verdicts)` in the SQL editor.)

- Rejudges run **after** everyone's new submissions, and do not make anyone's real submission look further back in the queue.
- A person's old verdict and rating stay until the new result arrives. **If the rejudge cannot finish** (judge down, problem missing), the old result is put back untouched.
- **A changed verdict changes the rating.** Accepted becoming Wrong answer takes the points away; the reverse gives them back.
- While being rejudged, a submission shows as queued again for a moment.
- Roll out in this order: run `0015_judgement_history.sql`, then redeploy the worker. A worker deployed *before* the migration still works (it falls back to the older save and only loses the extra detail).

## Fairness and capacity

- One person can have at most `WORKER_PER_USER` jobs running. Someone with a long backlog does not delay everyone else.
- `attempts.priority` (default 0, higher first) is there for contests; nothing sets it yet.
- Capacity is roughly `workers x WORKER_CONCURRENCY / seconds per submission`.

## Tests

`npm test` needs nothing. The database tests run the real migrations on a real PostgreSQL:

```
createdb uzbit_test
TEST_DATABASE_URL=postgres://user:pw@localhost:5432/uzbit_test npm run test:db
```

The database name must contain "test": the schema is dropped and rebuilt on every run.

## Capacity and load testing

See `LOADTEST.md`: how to run `npm run loadtest`, measured results, and the rule for sizing `WORKER_CONCURRENCY` against your Judge0.
