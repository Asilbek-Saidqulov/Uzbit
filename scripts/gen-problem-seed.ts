/**
 * Regenerates supabase/migrations/0020_seed_problems.sql from the built-in problems.
 *   npm run seed:problems
 * A test fails when the file and the source disagree, so run this after changing src/judge/data/problems.ts
 * (and remember that an already-applied seed is not re-applied: a change to a live problem is a new version).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROBLEMS } from '../src/judge/data/problems';
import { buildSeedSql } from './problemSeed';

export const SEED_FILE = join(import.meta.dirname, '../supabase/migrations/0020_seed_problems.sql');
writeFileSync(SEED_FILE, buildSeedSql(PROBLEMS));
console.log(`Wrote ${SEED_FILE} (${PROBLEMS.length} problems).`);
