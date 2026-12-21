import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool, PoolClient } from 'pg';
import { buildSeedSql } from '../../scripts/problemSeed.ts';
import { parseProblemRow } from '../../src/judge/catalog/problemRow.ts';
import { PROBLEMS } from '../../src/judge/data/problems.ts';
import type { JudgeProblem } from '../../src/judge/types.ts';
import { SKIP_DB, freshPool } from './db.ts';

/* Step 2.1 (migrations 0019 and 0020): the problem catalog. */

let pool: Pool;
before(async () => { if (!SKIP_DB) pool = await freshPool(); });
after(async () => { await pool?.end(); });

let counter = 0;
const uniqueId = (prefix = 'tp') => `${prefix}-${Date.now().toString(36)}-${++counter}`;
const codeFor = (id: string) => id.slice(-20).toUpperCase();

async function addProblem(id = uniqueId(), opts: { publish?: boolean; status?: string } = {}) {
  await pool.query(`insert into public.problems (id, code) values ($1, $2)`, [id, codeFor(id)]);
  await addVersion(id, 1, opts.publish ?? false);
  if (opts.publish) await pool.query(`update public.problems set status = 'published', current_version = 1 where id = $1`, [id]);
  if (opts.status && opts.status !== 'published') await pool.query(`update public.problems set status = $2 where id = $1`, [id, opts.status]);
  return id;
}
async function addVersion(id: string, version: number, publish: boolean, title = `Problem ${id} v${version}`) {
  await pool.query(
    `insert into public.problem_versions (problem_id, version, title, difficulty, tags, time_limit_ms, memory_mb, statement, input_spec, output_spec, hint, mode, languages, starters, public_tests, published_at)
     values ($1, $2, $3, 'easy', array['t'], 1000, 16, 'Statement', 'In', 'Out', '', 'stdio', array['python','cpp'], '{"python":"pass"}'::jsonb, '[{"input":"1","output":"2","example":true}]'::jsonb, $4)`,
    [id, version, title, publish ? new Date() : null]
  );
}
const rejects = (sql: string, params: unknown[], pattern: RegExp) => assert.rejects(pool.query(sql, params), pattern);

/** Runs queries as a browser would (anon or authenticated), inside a transaction that is rolled back. */
async function asRole<T>(role: 'anon' | 'authenticated', fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    return await fn(c);
  } finally {
    await c.query('rollback');
    c.release();
  }
}

/* ---------- the seed ---------- */

test('the seeded catalog is exactly the built-in problems: every field of every problem, as version 1, all published', { skip: SKIP_DB }, async () => {
  const { rows } = await pool.query(`select * from public.published_problems where id = any($1)`, [PROBLEMS.map((p) => p.id)]);
  assert.equal(rows.length, PROBLEMS.length);
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const p of PROBLEMS) {
    const parsed = parseProblemRow(byId.get(p.id));
    assert.ok(parsed.ok, parsed.ok ? '' : parsed.error);
    if (parsed.ok) assert.deepEqual(parsed.problem, { ...p, version: 1 }, p.id);
  }
  const state = await pool.query(`select id, status, current_version from public.problems where id = any($1)`, [PROBLEMS.map((p) => p.id)]);
  assert.ok(state.rows.every((r) => r.status === 'published' && r.current_version === 1));
});

test('running the seed again changes nothing, and never undoes a later version or a takedown', { skip: SKIP_DB }, async () => {
  const seed = readFileSync(join(import.meta.dirname, '../../supabase/migrations/0020_seed_problems.sql'), 'utf8');
  const count = async () => (await pool.query(`select (select count(*) from public.problems) as p, (select count(*) from public.problem_versions) as v`)).rows[0];
  const before = await count();
  await pool.query(seed);
  assert.deepEqual(await count(), before);

  // A setter publishes version 2 of ab-sum and archives gcd; re-running the seed must leave both alone.
  await addVersion('ab-sum', 2, true, 'A+B (corrected)');
  await pool.query(`update public.problems set current_version = 2 where id = 'ab-sum'`);
  await pool.query(`update public.problems set status = 'archived' where id = 'gcd'`);
  await pool.query(seed);
  assert.equal((await pool.query(`select version, title from public.published_problems where id = 'ab-sum'`)).rows[0].title, 'A+B (corrected)');
  assert.equal((await pool.query(`select count(*)::int as n from public.published_problems where id = 'gcd'`)).rows[0].n, 0);
  assert.equal((await pool.query(`select status from public.problems where id = 'gcd'`)).rows[0].status, 'archived');
  // put things back for any test that follows
  await pool.query(`update public.problems set current_version = 1 where id = 'ab-sum'`);
  await pool.query(`update public.problems set status = 'published' where id = 'gcd'`);
});

test('awkward text survives the seed exactly: quotes, backslashes, dollar signs, newlines, emoji', { skip: SKIP_DB }, async () => {
  const id = uniqueId('tricky');
  const tricky: JudgeProblem = {
    id, code: codeFor(id), title: `It's "quoted" \\ back`, difficulty: 'hard', tags: ["o'brien", 'a,b', '{curly}'],
    timeLimitMs: 2500, memoryMb: 64,
    statement: "Cost is $1, $$, $a$ and $1$.\nLine two with 'single' and \"double\" quotes, a backslash \\n, a tab\t and ≤ − ’ 🙂",
    inputSpec: '--', outputSpec: 'a\\b', hint: '', mode: 'function', entryFunction: 'solve', compare: { kind: 'float', absEps: 1e-9, relEps: 0.001 },
    languages: ['python', 'javascript'],
    starters: { python: 'def solve(x):\n    return "$u"\n', javascript: 'function solve(x) {\n  return `${x}`;\n}\n' },
    tests: [{ input: '[1, "it\'s"]', output: '"$$"', example: true, name: 'quote $ test' }, { input: '[]', output: 'null' }],
  };
  await pool.query(buildSeedSql([tricky]));
  const row = (await pool.query(`select * from public.published_problems where id = $1`, [id])).rows[0];
  const parsed = parseProblemRow(row);
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.error);
  if (parsed.ok) assert.deepEqual(parsed.problem, { ...tricky, version: 1 });
});

/* ---------- published versions never change ---------- */

test('a published version cannot be edited, un-published or deleted; a draft can', { skip: SKIP_DB }, async () => {
  const id = await addProblem(uniqueId(), { publish: true });
  await rejects(`update public.problem_versions set title = 'x' where problem_id = $1 and version = 1`, [id], /cannot be changed/);
  await rejects(`update public.problem_versions set statement = 'x' where problem_id = $1`, [id], /cannot be changed/);
  await rejects(`update public.problem_versions set published_at = null where problem_id = $1`, [id], /cannot be changed/);
  await rejects(`delete from public.problem_versions where problem_id = $1`, [id], /cannot be deleted/);

  await addVersion(id, 2, false);
  await pool.query(`update public.problem_versions set title = 'edited draft' where problem_id = $1 and version = 2`, [id]);
  await pool.query(`update public.problem_versions set published_at = now() where problem_id = $1 and version = 2`, [id]); // publishing it
  await rejects(`update public.problem_versions set title = 'again' where problem_id = $1 and version = 2`, [id], /cannot be changed/);

  await addVersion(id, 3, false);
  await pool.query(`delete from public.problem_versions where problem_id = $1 and version = 3`, [id]);
});

test('a problem with a published version cannot be deleted; one with only drafts can', { skip: SKIP_DB }, async () => {
  const published = await addProblem(uniqueId(), { publish: true });
  await rejects(`delete from public.problems where id = $1`, [published], /cannot be deleted/);
  assert.equal((await pool.query(`select count(*)::int as n from public.problem_versions where problem_id = $1`, [published])).rows[0].n, 1, 'nothing was lost');

  const draft = await addProblem();
  await pool.query(`delete from public.problems where id = $1`, [draft]);
  assert.equal((await pool.query(`select count(*)::int as n from public.problem_versions where problem_id = $1`, [draft])).rows[0].n, 0, 'its drafts went with it');
});

/* ---------- the live version ---------- */

test('the live version must be a published version of that problem', { skip: SKIP_DB }, async () => {
  const id = await addProblem(uniqueId(), { publish: true });
  await addVersion(id, 2, false);
  await rejects(`update public.problems set current_version = 2 where id = $1`, [id], /not published/);
  await rejects(`update public.problems set current_version = 9 where id = $1`, [id], /not published/);
  await pool.query(`update public.problem_versions set published_at = now() where problem_id = $1 and version = 2`, [id]);
  await pool.query(`update public.problems set current_version = 2 where id = $1`, [id]);
  await pool.query(`update public.problems set current_version = 1 where id = $1`, [id]); // rolling back to an older published version is allowed
});

test('a problem cannot be published without a published version, and a new problem starts as a draft', { skip: SKIP_DB }, async () => {
  const id = await addProblem();
  assert.deepEqual((await pool.query(`select status, current_version from public.problems where id = $1`, [id])).rows[0], { status: 'draft', current_version: null });
  await rejects(`update public.problems set status = 'published' where id = $1`, [id], /without a published version/);
  await rejects(`insert into public.problems (id, code, status) values ($1, 'X1', 'published')`, [uniqueId()], /without a published version/);
  await rejects(`insert into public.problems (id, code, current_version) values ($1, 'X2', 1)`, [uniqueId()], /not published/);
});

test('archiving a problem keeps its live version recorded and takes it out of the catalog', { skip: SKIP_DB }, async () => {
  const id = await addProblem(uniqueId(), { publish: true });
  assert.equal((await pool.query(`select count(*)::int as n from public.published_problems where id = $1`, [id])).rows[0].n, 1);
  await pool.query(`update public.problems set status = 'archived' where id = $1`, [id]);
  assert.equal((await pool.query(`select count(*)::int as n from public.published_problems where id = $1`, [id])).rows[0].n, 0);
  assert.equal((await pool.query(`select current_version from public.problems where id = $1`, [id])).rows[0].current_version, 1);
});

test('the catalog view shows the live version only, not a newer published one that has not been made live', { skip: SKIP_DB }, async () => {
  const id = await addProblem(uniqueId(), { publish: true });
  await addVersion(id, 2, true, 'newer but not live');
  const row = (await pool.query(`select version, title from public.published_problems where id = $1`, [id])).rows[0];
  assert.equal(row.version, 1);
  await pool.query(`update public.problems set current_version = 2 where id = $1`, [id]);
  assert.equal((await pool.query(`select title from public.published_problems where id = $1`, [id])).rows[0].title, 'newer but not live');
});

test('updated_at moves when a problem changes', { skip: SKIP_DB }, async () => {
  const id = await addProblem(uniqueId(), { publish: true });
  await pool.query(`update public.problems set updated_at = '2020-01-01' where id = $1`, [id]);
  assert.ok((await pool.query(`select updated_at > '2021-01-01' as moved from public.problems where id = $1`, [id])).rows[0].moved, 'a trigger overrides a hand-set timestamp');
});

/* ---------- the content rules ---------- */

test('the database refuses content that cannot be a problem', { skip: SKIP_DB }, async () => {
  const id = await addProblem();
  await rejects(`insert into public.problems (id, code) values ('Bad Id', 'B1')`, [], /violates check constraint/);
  await rejects(`insert into public.problems (id, code) values ('-leading', 'B2')`, [], /violates check constraint/);
  await rejects(`insert into public.problems (id, code) values ($1, $2)`, [uniqueId(), codeFor(id)], /duplicate key/);
  await rejects(`insert into public.problems (id, code, status) values ($1, 'B3', 'live')`, [uniqueId()], /violates check constraint/);

  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages) values ($1, 6, 't', 'impossible', 1000, 16, 's', 'i', 'o', 'stdio', array['python'])`, [id], /violates check constraint/);
  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages) values ($1, 6, 't', 'easy', 50, 16, 's', 'i', 'o', 'stdio', array['python'])`, [id], /violates check constraint/);
  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages) values ($1, 6, 't', 'easy', 1000, 0, 's', 'i', 'o', 'stdio', array['python'])`, [id], /violates check constraint/);
  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages) values ($1, 6, 't', 'easy', 1000, 16, 's', 'i', 'o', 'interactive', array['python'])`, [id], /violates check constraint/);
  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages) values ($1, 6, 't', 'easy', 1000, 16, 's', 'i', 'o', 'function', array['python'])`, [id], /violates check constraint/);
  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages) values ($1, 6, 't', 'easy', 1000, 16, 's', 'i', 'o', 'stdio', array[]::text[])`, [id], /violates check constraint/);
  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages) values ($1, 6, 't', 'easy', 1000, 16, 's', 'i', 'o', 'stdio', array['cobol'])`, [id], /violates check constraint/);
  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages, public_tests) values ($1, 6, 't', 'easy', 1000, 16, 's', 'i', 'o', 'stdio', array['python'], '{}'::jsonb)`, [id], /violates check constraint/);
  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages, compare) values ($1, 6, 't', 'easy', 1000, 16, 's', 'i', 'o', 'stdio', array['python'], '[]'::jsonb)`, [id], /violates check constraint/);
  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages) values ($1, 0, 't', 'easy', 1000, 16, 's', 'i', 'o', 'stdio', array['python'])`, [id], /violates check constraint/);
  await rejects(`insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages) values ('no-such-problem', 1, 't', 'easy', 1000, 16, 's', 'i', 'o', 'stdio', array['python'])`, [], /foreign key/);
});

/* ---------- who can see and change what ---------- */

for (const role of ['anon', 'authenticated'] as const) {
  test(`${role}: sees published problems and nothing else`, { skip: SKIP_DB }, async () => {
    const live = await addProblem(uniqueId(`vis-${role}`), { publish: true });
    const draft = await addProblem(uniqueId(`vis-${role}`));
    const archived = await addProblem(uniqueId(`vis-${role}`), { publish: true, status: 'archived' });
    const mixed = await addProblem(uniqueId(`vis-${role}`), { publish: true });
    await addVersion(mixed, 2, false, 'unpublished draft of a live problem');

    const everythingPublished = (await pool.query(`select count(*)::int as n from public.published_problems`)).rows[0].n;
    assert.ok(everythingPublished >= PROBLEMS.length + 2);
    await asRole(role, async (c) => {
      const view = (await c.query(`select id from public.published_problems where id like 'vis-${role}-%'`)).rows.map((r) => r.id);
      assert.deepEqual(view.sort(), [live, mixed].sort());
      assert.equal((await c.query(`select count(*)::int as n from public.published_problems`)).rows[0].n, everythingPublished, 'the same catalog as the server sees: nothing hidden that is published');
      const problems = (await c.query(`select id, status from public.problems where id like 'vis-${role}-%'`)).rows;
      assert.deepEqual(problems.map((r) => r.id).sort(), [live, mixed].sort());
      assert.ok(problems.every((r) => r.status === 'published'));
      const versions = (await c.query(`select problem_id, version from public.problem_versions where problem_id like 'vis-${role}-%'`)).rows;
      assert.deepEqual(versions.map((r) => `${r.problem_id}:${r.version}`).sort(), [`${live}:1`, `${mixed}:1`].sort(), 'no draft version, nothing of the draft or archived problems');
      assert.ok(!view.includes(draft) && !view.includes(archived));
    });
  });

  test(`${role}: cannot create, change or delete problems or versions`, { skip: SKIP_DB }, async () => {
    const id = await addProblem(uniqueId('ro'), { publish: true });
    const attempts = [
      `insert into public.problems (id, code) values ('hacked', 'HK1')`,
      `update public.problems set status = 'archived' where id = '${id}'`,
      `delete from public.problems where id = '${id}'`,
      `insert into public.problem_versions (problem_id, version, title, difficulty, time_limit_ms, memory_mb, statement, input_spec, output_spec, mode, languages) values ('${id}', 9, 't', 'easy', 1000, 16, 's', 'i', 'o', 'stdio', array['python'])`,
      `update public.problem_versions set title = 'x' where problem_id = '${id}'`,
      `delete from public.problem_versions where problem_id = '${id}'`,
    ];
    for (const sql of attempts) {
      await asRole(role, async (c) => {
        await assert.rejects(c.query(sql), /permission denied|row-level security/, sql);
      });
    }
    assert.equal((await pool.query(`select status from public.problems where id = $1`, [id])).rows[0].status, 'published', 'nothing changed');
  });
}

/* ---------- the operations documented in PROBLEMS.md (there is no setter UI yet) ---------- */

test('the documented SQL works: correct a problem with a new version, take it down, bring it back, roll back', { skip: SKIP_DB }, async () => {
  const id = await addProblem(uniqueId('doc'), { publish: true });
  const live = async () => (await pool.query(`select version, statement from public.published_problems where id = $1`, [id])).rows[0] as { version: number; statement: string } | undefined;

  // 1. Correct the statement: copy the live version, edit the copy, publish it, make it live.
  await pool.query(
    `insert into public.problem_versions (problem_id, version, title, difficulty, tags, time_limit_ms, memory_mb, statement, input_spec, output_spec, hint, mode, compare, entry_function, languages, starters, public_tests)
     select problem_id, version + 1, title, difficulty, tags, time_limit_ms, memory_mb, statement, input_spec, output_spec, hint, mode, compare, entry_function, languages, starters, public_tests
       from public.problem_versions
      where problem_id = $1 and version = (select current_version from public.problems where id = $1)`,
    [id]
  );
  assert.equal((await live())?.version, 1, 'a draft copy changes nothing for anyone');
  await pool.query(`update public.problem_versions set statement = 'Corrected statement' where problem_id = $1 and version = 2 and published_at is null`, [id]);
  await pool.query(`update public.problem_versions set published_at = now() where problem_id = $1 and version = 2`, [id]);
  assert.equal((await live())?.version, 1, 'published, but not live yet');
  await pool.query(`update public.problems set current_version = 2 where id = $1`, [id]);
  assert.deepEqual(await live(), { version: 2, statement: 'Corrected statement' });

  // 2. Take it down, then bring it back.
  await pool.query(`update public.problems set status = 'archived' where id = $1`, [id]);
  assert.equal(await live(), undefined);
  await pool.query(`update public.problems set status = 'published' where id = $1`, [id]);
  assert.equal((await live())?.version, 2);

  // 3. Roll back to the first version.
  await pool.query(`update public.problems set current_version = 1 where id = $1`, [id]);
  assert.equal((await live())?.version, 1);
});
