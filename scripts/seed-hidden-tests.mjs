#!/usr/bin/env node
/**
 * One-time migration: seed the private hidden_tests table before deleting
 * api/_data/hiddenTests.ts.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/seed-hidden-tests.mjs
 */
import { HIDDEN_TESTS } from '../api/_data/hiddenTests.ts';

const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const rows = Object.entries(HIDDEN_TESTS).map(([problem_id, tests]) => ({ problem_id, tests }));
const res = await fetch(`${url}/rest/v1/hidden_tests`, {
  method: 'POST',
  headers: {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates',
  },
  body: JSON.stringify(rows),
});

if (!res.ok) {
  console.error('Seed failed', res.status, await res.text());
  process.exit(1);
}
console.log(`Seeded ${rows.length} problems into hidden_tests`);
