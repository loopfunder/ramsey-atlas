import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGraphsIndex } from '../tools/registry/registry-format.mjs';

test('publication moves an item from the illustrated work list to a credited specimen', () => {
  const spec = {n: 5, s: 3, t: 3};
  const item = {item_id: 'r001', spec, detail: {tier: 'starter', preview: 'thumbs/slot-r001.svg'}};
  const entry = {file: 'r001.json', name: 'maker', spec, text: JSON.stringify({
    id: 'r001', title: 'Ring', rows: ['01001','10100','01010','00101','10010'],
  })};
  assert.deepEqual(buildGraphsIndex([], [item]).index.open, [item]);
  const {index} = buildGraphsIndex([entry], [item]);
  assert.deepEqual(index.open, []);
  assert.equal(index.graphs[0].tier, 'starter');
  assert.equal(index.graphs[0].author, 'maker');
});
