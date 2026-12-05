import test from 'node:test';
import assert from 'node:assert/strict';
import { drawNames } from '../draw.js';

test('three participants with a mutual exclusion have no valid draw', () => {
  assert.equal(drawNames(['a', 'b', 'c'], [['a', 'b']]), null);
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
