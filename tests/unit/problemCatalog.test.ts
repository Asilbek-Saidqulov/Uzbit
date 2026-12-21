import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProblemCatalog, type CatalogSource } from '../../src/judge/catalog/problemCatalog.ts';
import type { JudgeProblem } from '../../src/judge/types.ts';
import { SAMPLE, toRow } from './catalogHelpers.ts';

const A: JudgeProblem = { ...SAMPLE, id: 'alpha', code: 'A01', title: 'Alpha (built-in)' };
const B: JudgeProblem = { ...SAMPLE, id: 'beta', code: 'B01', title: 'Beta (built-in)' };
const C: JudgeProblem = { ...SAMPLE, id: 'gamma', code: 'C01', title: 'Gamma (built-in)' };
const BUILT_IN = [A, B, C];

/** A fake database. `rows` are the published_problems view, `status` the problems table. Set `down` to make every read fail. */
function fakeDb() {
  const db = {
    rows: new Map<string, Record<string, unknown>>(),
    status: new Map<string, string>(),
    down: false,
    reads: { published: 0, status: 0, list: 0 },
    publish(p: JudgeProblem, version = 1, title = `${p.title} (database v${version})`) {
      db.rows.set(p.id, toRow({ ...p, title }, version));
      db.status.set(p.id, 'published');
    },
    setStatus(id: string, status: string | null) {
      db.rows.delete(id);
      if (status === null) db.status.delete(id); else db.status.set(id, status);
    },
  };
  const source: CatalogSource = {
    async published(id) { db.reads.published++; if (db.down) throw new Error('database down'); return db.rows.get(id) ?? null; },
    async status(id) { db.reads.status++; if (db.down) throw new Error('database down'); return db.status.get(id) ?? null; },
    async listPublished() { db.reads.list++; if (db.down) throw new Error('database down'); return [...db.rows.values()]; },
    async statuses() { if (db.down) throw new Error('database down'); return [...db.status].map(([id, status]) => ({ id, status })); },
  };
  return { db, source };
}

function rig(extra: Partial<Parameters<typeof createProblemCatalog>[0]> = {}) {
  const { db, source } = fakeDb();
  let t = 1_000_000;
  const events: string[] = [];
  const catalog = createProblemCatalog({ source, fallback: BUILT_IN, now: () => t, log: (_l, event) => { events.push(event); }, ...extra });
  return { db, catalog, events, advance: (ms: number) => { t += ms; } };
}

/* ---------- get ---------- */

test('a published problem in the database wins over the built-in one, and carries its version', async () => {
  const { db, catalog } = rig();
  db.publish(A, 3);
  const p = await catalog.get('alpha');
  assert.equal(p?.title, 'Alpha (built-in) (database v3)');
  assert.equal(p?.version, 3);
});

test('a problem the database knows nothing about falls back to the built-in one, which has no version', async () => {
  const { catalog } = rig();
  const p = await catalog.get('beta');
  assert.equal(p?.title, 'Beta (built-in)');
  assert.equal(p?.version, undefined);
});

test('an unknown problem is simply not there', async () => {
  const { catalog } = rig();
  assert.equal(await catalog.get('nope'), undefined);
});

test('a problem the database says is a draft or archived cannot be judged, even though a built-in copy exists', async () => {
  for (const status of ['draft', 'archived']) {
    const { db, catalog } = rig();
    db.setStatus('alpha', status);
    assert.equal(await catalog.get('alpha'), undefined, status);
  }
});

test('ids that cannot be real never reach the database', async () => {
  const { db, catalog } = rig();
  for (const id of ['', 'Alpha', 'a b', 'x'.repeat(65), '../etc', 'a&select=*', '-x', 5 as unknown as string]) assert.equal(await catalog.get(id), undefined);
  assert.deepEqual(db.reads, { published: 0, status: 0, list: 0 });
});

test('answers are reused for a while, then the database is asked again, so a new version takes effect', async () => {
  const { db, catalog, advance } = rig({ ttlMs: 30_000 });
  db.publish(A, 1);
  assert.equal((await catalog.get('alpha'))?.version, 1);
  db.publish(A, 2);
  advance(29_000);
  assert.equal((await catalog.get('alpha'))?.version, 1, 'still cached');
  assert.equal(db.reads.published, 1);
  advance(2_000);
  assert.equal((await catalog.get('alpha'))?.version, 2, 'asked again');
});

test('taking a problem down takes effect within the short "miss" window', async () => {
  const { db, catalog, advance } = rig({ ttlMs: 30_000, missTtlMs: 10_000 });
  db.publish(A, 1);
  assert.ok(await catalog.get('alpha'));
  advance(31_000);
  db.setStatus('alpha', 'archived');
  assert.equal(await catalog.get('alpha'), undefined);
  db.publish(A, 2); // published again
  advance(11_000);
  assert.equal((await catalog.get('alpha'))?.version, 2);
});

test('if the database cannot be read and nothing was ever read from it, the built-in problem is used', async () => {
  const { db, catalog, events } = rig();
  db.down = true;
  assert.equal((await catalog.get('alpha'))?.title, 'Alpha (built-in)');
  assert.ok(events.includes('catalog_using_builtin'));
});

test('during an outage what the database last said is kept, for a limited time', async () => {
  const { db, catalog, advance, events } = rig({ ttlMs: 30_000, staleMs: 15 * 60_000 });
  db.publish(A, 4);
  assert.equal((await catalog.get('alpha'))?.version, 4);
  db.down = true;
  advance(60_000);
  assert.equal((await catalog.get('alpha'))?.version, 4, 'the last good answer, not the built-in one');
  assert.ok(events.includes('catalog_serving_stale'));
  advance(20 * 60_000);
  assert.equal((await catalog.get('alpha'))?.title, 'Alpha (built-in)', 'too old now');
});

test('a struggling database is not asked again on every call', async () => {
  const { db, catalog, advance } = rig();
  db.down = true;
  for (let i = 0; i < 20; i++) await catalog.get('alpha');
  assert.equal(db.reads.published, 1);
  advance(5_500);
  await catalog.get('alpha');
  assert.equal(db.reads.published, 2, 'tried again after a few seconds');
});

test('the last good answer is not lost by the first failure', async () => {
  const { db, catalog, advance } = rig({ ttlMs: 1_000 });
  db.publish(A, 4);
  await catalog.get('alpha');
  db.down = true;
  for (let i = 0; i < 4; i++) { advance(6_000); assert.equal((await catalog.get('alpha'))?.version, 4, `failure ${i + 1}`); }
});

test('a malformed published row is logged and never served', async () => {
  const { db, catalog, events } = rig();
  db.rows.set('alpha', { ...toRow(A), difficulty: 'extreme' });
  db.status.set('alpha', 'published');
  const p = await catalog.get('alpha');
  assert.equal(p?.title, 'Alpha (built-in)');
  assert.equal(p?.version, undefined);
  assert.ok(events.includes('catalog_invalid_row'));
});

test('a malformed row does not displace the last good answer either', async () => {
  const { db, catalog, advance } = rig({ ttlMs: 1_000 });
  db.publish(A, 2);
  await catalog.get('alpha');
  db.rows.set('alpha', { ...toRow(A, 3), time_limit_ms: 0 });
  advance(2_000);
  assert.equal((await catalog.get('alpha'))?.version, 2);
});

test('"published" but with no published row is treated as unreadable, not as taken down', async () => {
  const { db, catalog } = rig();
  db.status.set('alpha', 'published'); // no view row
  assert.equal((await catalog.get('alpha'))?.title, 'Alpha (built-in)');
});

test('a problem seen being taken down stays down through an outage; the built-in copy does not bring it back', async () => {
  const { db, catalog, advance, events } = rig({ ttlMs: 1_000, missTtlMs: 1_000 });
  db.publish(A, 1);
  assert.ok(await catalog.get('alpha'));
  advance(2_000);
  db.setStatus('alpha', 'archived');
  assert.equal(await catalog.get('alpha'), undefined);
  db.down = true;
  advance(6_000);
  assert.equal(await catalog.get('alpha'), undefined);
  assert.ok(events.includes('catalog_retired_stays_down'));
  db.down = false;
  db.publish(A, 2);
  advance(6_000);
  assert.equal((await catalog.get('alpha'))?.version, 2, 'and publishing it again brings it back');
});

test('only a bounded number of ids is remembered', async () => {
  const { db, catalog } = rig({ maxEntries: 10 });
  for (let i = 0; i < 30; i++) await catalog.get(`unknown-${i}`);
  const before = db.reads.published;
  await catalog.get('unknown-0'); // long since forgotten
  assert.equal(db.reads.published, before + 1);
  await catalog.get('unknown-29'); // recent: still remembered
  assert.equal(db.reads.published, before + 1);
});

/* ---------- list ---------- */

test('list: database problems win, built-in order is kept, database-only problems follow sorted by code', async () => {
  const { db, catalog } = rig();
  db.publish(B, 2);
  const extra1: JudgeProblem = { ...SAMPLE, id: 'zeta', code: 'Z01', title: 'Zeta' };
  const extra2: JudgeProblem = { ...SAMPLE, id: 'eta', code: 'E01', title: 'Eta' };
  db.publish(extra1, 1, 'Zeta');
  db.publish(extra2, 1, 'Eta');
  const list = await catalog.list();
  assert.deepEqual(list.map((p) => p.id), ['alpha', 'beta', 'gamma', 'eta', 'zeta']);
  assert.equal(list[1].version, 2);
  assert.equal(list[0].version, undefined);
});

test('list: a built-in problem the database has taken down is not listed; one it has never heard of is', async () => {
  const { db, catalog } = rig();
  db.setStatus('alpha', 'draft');
  db.setStatus('beta', 'archived');
  assert.deepEqual((await catalog.list()).map((p) => p.id), ['gamma']);
});

test('list: a malformed row is skipped (and logged); the built-in copy is shown instead', async () => {
  const { db, catalog, events } = rig();
  db.rows.set('alpha', { ...toRow(A), memory_mb: 0 });
  db.status.set('alpha', 'published');
  const list = await catalog.list();
  assert.equal(list[0].title, 'Alpha (built-in)');
  assert.ok(events.includes('catalog_invalid_row'));
});

test('list: reused for a while; when the database fails the last list is kept, and at first the built-in problems', async () => {
  const { db, catalog, advance } = rig({ ttlMs: 30_000 });
  db.down = true;
  assert.deepEqual((await catalog.list()).map((p) => p.id), ['alpha', 'beta', 'gamma']);
  db.down = false;
  db.publish(A, 5);
  const fresh = await catalog.list();
  assert.equal(fresh[0].version, 5);
  const reads = db.reads.list;
  await catalog.list();
  assert.equal(db.reads.list, reads, 'cached');
  advance(31_000);
  db.down = true;
  assert.equal((await catalog.list())[0].version, 5, 'the last list survives an outage');
});
