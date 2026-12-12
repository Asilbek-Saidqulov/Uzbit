import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { PROBLEMS } from '../judge/data/problems.ts';
import { FAILED_VERDICTS, LESSON_XP, MAX_PENALTY_SHARE, PENALTY_PER_FAIL, PROBLEM_POINTS } from './scoring.ts';
import { RESERVED_USERNAMES, USERNAME_COOLDOWN_DAYS, USERNAME_MAX, USERNAME_MIN } from './username.ts';

/* The database works out public rating and XP, the browser works out your own. These tests keep the two rulebooks identical. */

const sql = readFileSync(new URL('../../supabase/migrations/0003_usernames_and_scores.sql', import.meta.url), 'utf8');
/** 0004 holds the access rules for attempts (RLS, verified column). */
const access = readFileSync(new URL('../../supabase/migrations/0004_verified_attempts.sql', import.meta.url), 'utf8');
/** 0008 redefines recompute_stats to stop penalising time_limit (shared Judge0 noise). */
const verified = readFileSync(new URL('../../supabase/migrations/0008_no_tle_penalty.sql', import.meta.url), 'utf8');

const quotedList = (text: string): string[] => [...text.matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('every problem in the catalog has the right row in problem_points, and no others', () => {
  const rows = new Map<string, [string, number]>();
  for (const m of sql.matchAll(/\('([^']+)',\s*'(easy|medium|hard)',\s*(\d+)\)/g)) rows.set(m[1], [m[2], Number(m[3])]);
  const expected = new Map(PROBLEMS.map((p) => [p.id, [p.difficulty, PROBLEM_POINTS[p.difficulty]] as [string, number]]));
  assert.deepStrictEqual([...rows.entries()].sort(), [...expected.entries()].sort());
});

test('the database penalises the same verdicts, by the same amount', () => {
  const list = /a\.verdict in \(([^)]*)\)/.exec(verified);
  assert.ok(list, 'the failed-verdict list is missing from the SQL');
  assert.deepStrictEqual(quotedList(list[1]).sort(), [...FAILED_VERDICTS].sort());
  assert.strictEqual(PENALTY_PER_FAIL, 1, 'the SQL counts one point per failed try');
  assert.ok(verified.includes(`floor(pp.points * ${MAX_PENALTY_SHARE})`));
});

test('the database gives the same XP per lesson', () => {
  assert.ok(verified.includes(`xp = new_rating + new_lessons * ${LESSON_XP}`));
});

test('the database enforces the same username rules', () => {
  const pattern = `^[a-z][a-z0-9_]{${USERNAME_MIN - 1},${USERNAME_MAX - 1}}$`;
  assert.ok(sql.includes(`'${pattern}'`), 'username pattern differs');
  assert.ok(sql.includes(`interval '${USERNAME_COOLDOWN_DAYS} days'`), 'cooldown differs');
  const reserved = /array\[([^\]]*)\]/.exec(sql);
  assert.ok(reserved, 'the reserved list is missing from the SQL');
  assert.deepStrictEqual(quotedList(reserved[1]).sort(), [...RESERVED_USERNAMES].sort());
});

test('nobody can write a rating or reach the public view for writing', () => {
  assert.ok(sql.includes('revoke update on public.profiles from anon, authenticated'));
  assert.ok(sql.includes('grant update (display_name) on public.profiles to authenticated'));
  assert.ok(sql.includes('revoke all on public.public_profiles from public, anon, authenticated'));
  assert.ok(sql.includes('grant select on public.public_profiles to anon, authenticated'));
  assert.ok(sql.includes('revoke all on function public.recompute_stats(uuid) from public, anon, authenticated'));
});

test('the public view shows only handle, scores and join date', () => {
  const view = /create or replace view public\.public_profiles as\s+select ([^;]*?)\s+from public\.profiles/.exec(sql);
  assert.ok(view, 'the public view is missing from the SQL');
  assert.deepStrictEqual(
    view[1].split(',').map((c) => c.trim()),
    ['username', 'rating', 'xp', 'solved', 'lessons_done', 'created_at']
  );
});

test('rating counts verified attempts only, in both places the function reads attempts', () => {
  const start = verified.indexOf('create or replace function public.recompute_stats');
  const fn = verified.slice(start, verified.indexOf('$$;', verified.indexOf('as $$', start)) + 3);
  assert.ok(fn.includes("where user_id = target and verdict = 'accepted' and verified"), 'solves must be verified');
  assert.ok(/where a\.user_id = target\s+and a\.verified/.test(fn), 'failed tries must be verified too');
  assert.strictEqual((fn.match(/verified/g) ?? []).length, 2);
});

test('the browser can no longer write or delete attempts', () => {
  assert.ok(access.includes('drop policy if exists "attempts: insert own" on public.attempts'));
  assert.ok(access.includes('drop policy if exists "attempts: delete own" on public.attempts'));
  assert.ok(access.includes('revoke insert, update, delete on public.attempts from anon, authenticated'));
  assert.ok(access.includes('add column if not exists verified boolean not null default false'));
});
