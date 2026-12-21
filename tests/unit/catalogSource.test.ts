import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restCatalogSource } from '../../server/catalogSource.ts';
import { RestError, type Rest } from '../../server/supabaseRest.ts';

function rest(answer: (path: string) => unknown) {
  const paths: string[] = [];
  const r: Rest = { rpc: async () => { throw new Error('not used'); }, select: (async (path: string) => { paths.push(path); const a = answer(path); if (a instanceof Error) throw a; return a; }) as Rest['select'] };
  return { r, paths };
}

test('a published problem is read from the catalog view by id, and the id is encoded', async () => {
  const { r, paths } = rest(() => [{ id: 'x' }]);
  assert.deepEqual(await restCatalogSource(r).published('ab-sum'), { id: 'x' });
  assert.equal(paths[0], 'published_problems?id=eq.ab-sum&select=*');
  await restCatalogSource(r).published('a&select=*,hidden');
  assert.equal(paths[1], 'published_problems?id=eq.a%26select%3D*%2Chidden&select=*');
});

test('no row, or an unexpected answer, is "none"', async () => {
  for (const answer of [[], null, {}, 'oops']) assert.equal(await restCatalogSource(rest(() => answer).r).published('x'), null);
});

test('status is read from the problems table, and is null when there is no row or no text', async () => {
  const { r, paths } = rest(() => [{ status: 'draft' }]);
  assert.equal(await restCatalogSource(r).status('x'), 'draft');
  assert.equal(paths[0], 'problems?id=eq.x&select=status');
  assert.equal(await restCatalogSource(rest(() => []).r).status('x'), null);
  assert.equal(await restCatalogSource(rest(() => [{ status: 5 }]).r).status('x'), null);
});

test('the lists are read whole, and a non-list is an error rather than "no problems"', async () => {
  const { r, paths } = rest((p) => (p.startsWith('problems') ? [{ id: 'a', status: 'published' }] : [{ id: 'a' }]));
  const source = restCatalogSource(r);
  assert.deepEqual(await source.listPublished(), [{ id: 'a' }]);
  assert.deepEqual(await source.statuses(), [{ id: 'a', status: 'published' }]);
  assert.deepEqual(paths, ['published_problems?select=*&order=code.asc', 'problems?select=id,status']);
  await assert.rejects(restCatalogSource(rest(() => null).r).listPublished(), /did not return a list/);
  await assert.rejects(restCatalogSource(rest(() => ({})).r).statuses(), /did not return a list/);
});

test('errors from the database are passed on, so the catalog knows it could not read', async () => {
  const source = restCatalogSource(rest(() => new RestError(404, 'relation does not exist')).r);
  await assert.rejects(source.published('x'), RestError);
  await assert.rejects(source.status('x'), RestError);
});
