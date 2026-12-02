import test from 'node:test';
import assert from 'node:assert/strict';
import { bestFirst } from '../src/main.js';

test('the collection leads with the highest tier, most recent first, without changing the input', () => {
  const graphs = [
    { id: 'r001', tier: 'starter' }, { id: 'r002', tier: 'standard' }, { id: 'r003', tier: 'showcase' },
    { id: 'r006', tier: 'starter' }, { id: 'r019', tier: 'standard' }, { id: 'r024', tier: 'showcase' },
  ];
  assert.deepEqual(bestFirst(graphs).map(g => g.id), ['r024', 'r003', 'r019', 'r002', 'r006', 'r001']);
  assert.equal(graphs[0].id, 'r001');
  assert.deepEqual(bestFirst([]), []);
});
