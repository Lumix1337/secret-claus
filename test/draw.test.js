import test from 'node:test';
import assert from 'node:assert/strict';
import { drawNames } from '../draw.js';

test('fewer than two participants cannot form a draw', () => {
  assert.equal(drawNames([], []), null);
  assert.equal(drawNames(['a'], []), null);
});

test('three participants with a mutual exclusion have no valid draw', () => {
  assert.equal(drawNames(['a', 'b', 'c'], [['a', 'b']]), null);
});

test('four participants where one is excluded from everyone have no valid draw', () => {
  assert.equal(drawNames(['a', 'b', 'c', 'd'], [['a', 'b'], ['a', 'c'], ['a', 'd']]), null);
});

test('four participants split into two excluded couples always have a valid draw', () => {
  const players = ['a', 'b', 'c', 'd'];
  for (let sample = 0; sample < 20; sample++) {
    const result = drawNames(players, [['a', 'b'], ['c', 'd']]);
    assert.ok(result);
    assert.deepEqual(result.map(([giver]) => giver).sort(), players);
    assert.deepEqual(result.map(([, recipient]) => recipient).sort(), players);
    for (const [giver, recipient] of result) {
      assert.notEqual(giver, recipient);
      assert.ok(!['ab', 'ba', 'cd', 'dc'].includes(giver + recipient));
    }
  }
});

test('every person gives and receives exactly once and exclusions are reciprocal', () => {
  const players = ['a', 'b', 'c', 'd', 'e', 'f'];
  for (let sample = 0; sample < 30; sample++) {
    const result = drawNames(players, [['a', 'b'], ['c', 'd']]);
    assert.deepEqual(result.map(([giver]) => giver).sort(), players);
    assert.deepEqual(result.map(([, recipient]) => recipient).sort(), players);
    for (const [giver, recipient] of result) {
      assert.notEqual(giver, recipient);
      assert.ok(!['ab', 'ba', 'cd', 'dc'].includes(giver + recipient));
    }
  }
});

test('large group of sixty participants with fifteen mutual exclusions produces a valid draw', () => {
  const players = Array.from({ length: 60 }, (_, index) => 'p' + index);
  const exclusions = Array.from({ length: 15 }, (_, index) => [players[index * 2], players[index * 2 + 1]]);
  const forbidden = new Set(exclusions.flatMap(([a, b]) => [a + ':' + b, b + ':' + a]));
  const result = drawNames(players, exclusions);
  assert.ok(result);
  assert.equal(result.length, 60);
  assert.deepEqual(result.map(([giver]) => giver).sort(), [...players].sort());
  assert.deepEqual(result.map(([, recipient]) => recipient).sort(), [...players].sort());
  for (const [giver, recipient] of result) {
    assert.notEqual(giver, recipient);
    assert.ok(!forbidden.has(giver + ':' + recipient));
  }
});
