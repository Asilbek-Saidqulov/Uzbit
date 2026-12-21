import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProblemCatalog, type CatalogSource } from '../../src/judge/catalog/problemCatalog.ts';
import { PROBLEMS } from '../../src/judge/data/problems.ts';
import { checkSubmitRequest } from '../../src/judge/engine/serverJudge.ts';
import { toRow } from './catalogHelpers.ts';

/* What the API does with the catalog: a submission is accepted only for a problem the catalog says can be judged. */

const sourceFor = (rows: Record<string, unknown>[], statuses: Record<string, string>): CatalogSource => ({
  published: async (id) => rows.find((r) => r.id === id) ?? null,
  status: async (id) => statuses[id] ?? null,
  listPublished: async () => rows,
  statuses: async () => Object.entries(statuses).map(([id, status]) => ({ id, status })),
});
const ab = PROBLEMS.find((p) => p.id === 'ab-sum')!;
const body = { problemId: 'ab-sum', language: 'python', code: 'print(1)' };

test('a published problem is accepted, with the database version', async () => {
  const catalog = createProblemCatalog({ source: sourceFor([toRow(ab, 6)], { 'ab-sum': 'published' }), fallback: PROBLEMS });
  const r = await checkSubmitRequest(body, (id) => catalog.get(id));
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.problem.version, 6);
});

test('before the seed is applied the built-in problem is accepted, so a deploy ahead of its migrations keeps working', async () => {
  const catalog = createProblemCatalog({ source: sourceFor([], {}), fallback: PROBLEMS });
  const r = await checkSubmitRequest(body, (id) => catalog.get(id));
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.problem.version, undefined);
});

test('a problem that was taken down is refused as unknown, whatever the built-in data says', async () => {
  for (const status of ['draft', 'archived']) {
    const catalog = createProblemCatalog({ source: sourceFor([], { 'ab-sum': status }), fallback: PROBLEMS });
    const r = await checkSubmitRequest(body, (id) => catalog.get(id));
    assert.equal(r.ok, false, status);
    if (!r.ok) assert.deepEqual([r.error, r.message], ['bad_request', 'Unknown problem.']);
  }
});

test('a language the new version of the problem no longer accepts is refused', async () => {
  const narrowed = { ...toRow(ab, 2), languages: ['cpp'] };
  const catalog = createProblemCatalog({ source: sourceFor([narrowed], { 'ab-sum': 'published' }), fallback: PROBLEMS });
  const r = await checkSubmitRequest(body, (id) => catalog.get(id));
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.message, /does not accept that language/);
});
