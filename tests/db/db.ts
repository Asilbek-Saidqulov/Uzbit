import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

/**
 * Database tests run the real migrations on a real PostgreSQL, so queue and trigger behaviour is tested, not guessed.
 *
 *   TEST_DATABASE_URL=postgres://postgres:pw@localhost:5432/uzbit_test npm run test:db
 *
 * Without TEST_DATABASE_URL these tests are skipped (so `npm test` and CI without a database keep working).
 * The schema is DROPPED and rebuilt on every run, so the database name must contain "test".
 */

export const DATABASE_URL = process.env.TEST_DATABASE_URL;
export const SKIP_DB: string | false = DATABASE_URL ? false : 'set TEST_DATABASE_URL to a disposable PostgreSQL database';

const ROOT = join(import.meta.dirname, '../..');

function assertDisposable(url: string): void {
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  if (!/test/i.test(name)) {
    throw new Error(`Refusing to wipe database "${name}": TEST_DATABASE_URL must point at a database whose name contains "test".`);
  }
}

/** Drops everything, then applies the Supabase stand-ins and every migration in order. */
export async function freshPool(max = 30): Promise<Pool> {
  if (!DATABASE_URL) throw new Error('TEST_DATABASE_URL is not set');
  assertDisposable(DATABASE_URL);
  const pool = new Pool({ connectionString: DATABASE_URL, max });
  await pool.query('drop schema if exists public cascade; drop schema if exists auth cascade; create schema public;');
  await pool.query(readFileSync(join(ROOT, 'tests/db/bootstrap.sql'), 'utf8'));
  const dir = join(ROOT, 'supabase/migrations');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    try {
      await pool.query(readFileSync(join(dir, file), 'utf8'));
    } catch (e) {
      throw new Error(`migration ${file} failed: ${(e as Error).message}`);
    }
  }
  return pool;
}

let nextUser = 0;
export async function addUser(pool: Pool): Promise<string> {
  const { rows } = await pool.query('insert into auth.users (email) values ($1) returning id', [`u${++nextUser}@test.local`]);
  return rows[0].id as string;
}

/** Enqueues like api/submit.ts does. */
export async function enqueue(pool: Pool, userId: string, problemId = 'ab-sum', total = 14): Promise<string> {
  const { rows } = await pool.query('select id from public.enqueue_attempt($1, $2, $3, $4, $5, $6, $7)', [
    userId, problemId, 'python', 'print(1)', 'unavailable', 0, total,
  ]);
  return rows[0].id as string;
}

/** Marks a claimed or queued attempt as judged, like api/submit.ts does. */
export async function judge(pool: Pool, id: string, verdict: string, passed = 14, total = 14): Promise<void> {
  await pool.query(
    `update public.attempts set status = 'judged', verdict = $2, passed = $3, total = $4, message = '', lease_until = null, verified = true where id = $1`,
    [id, verdict, passed, total]
  );
}

export async function stats(pool: Pool, userId: string): Promise<{ rating: number; solved: number }> {
  const { rows } = await pool.query('select rating, solved from public.profiles where id = $1', [userId]);
  return { rating: Number(rows[0].rating), solved: Number(rows[0].solved) };
}

export interface Claimed { id: string; user_id: string; problem_id: string }

/** One worker asking for one job. Returns null when there is nothing it may take. */
export async function claim(pool: Pool, worker = 'w1', perUser = 2): Promise<Claimed | null> {
  const { rows } = await pool.query('select * from public.claim_next_submission($1, $2)', [worker, perUser]);
  return (rows[0] as Claimed | undefined) ?? null;
}

export async function attempt(pool: Pool, id: string): Promise<Record<string, any>> {
  const { rows } = await pool.query('select * from public.attempts where id = $1', [id]);
  return rows[0];
}

/** Moves a job's lease into the past, as if its worker had died. */
export async function expireLease(pool: Pool, id: string): Promise<void> {
  await pool.query(`update public.attempts set lease_until = now() - interval '1 second' where id = $1`, [id]);
}
