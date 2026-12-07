import test from 'node:test';
import assert from 'node:assert';
import { EMBLEM_CELLS_PER_TIER, EMBLEM_FILL_ORDER, filledCells, nextCells } from './tierEmblem.ts';
import { TIERS } from './scoring.ts';

test('there is one emblem step for every tier', () => {
  assert.strictEqual(EMBLEM_CELLS_PER_TIER.length, TIERS.length);
});

test('the fill order uses every square once', () => {
  assert.deepStrictEqual([...EMBLEM_FILL_ORDER].sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
});

test('a higher tier fills more squares and keeps the earlier ones', () => {
  let before: number[] = [];
  EMBLEM_CELLS_PER_TIER.forEach((count, i) => {
    const now = filledCells(i);
    assert.strictEqual(now.length, count);
    for (const cell of before) assert.ok(now.includes(cell), `tier ${i} lost square ${cell}`);
    before = now;
  });
  assert.deepStrictEqual(filledCells(0), [4]);
  assert.strictEqual(filledCells(EMBLEM_CELLS_PER_TIER.length - 1).length, 9);
});

test('the squares for the next tier are the ones not yet filled', () => {
  assert.deepStrictEqual(nextCells(0), [1, 7]);
  assert.deepStrictEqual(nextCells(EMBLEM_CELLS_PER_TIER.length - 1), []);
  for (let i = 0; i < EMBLEM_CELLS_PER_TIER.length - 1; i++) {
    for (const cell of nextCells(i)) assert.ok(!filledCells(i).includes(cell));
  }
});

test('out-of-range tiers are held to the first and last', () => {
  assert.deepStrictEqual(filledCells(-3), [4]);
  assert.strictEqual(filledCells(99).length, 9);
});
