import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { samples } from '../src/samples.js';
import { makeThumbs } from '../tools/make-thumbs.mjs';
import { tripleCensus } from '../src/viewer.js';

test('pentagon triples partition all ten triples and give real example vertices', () => {
  const rows = samples[0].rows;
  const census = tripleCensus(rows);
  assert.deepEqual(census.map(c => c.count), [0, 5, 5, 0]);
  for (const [edges, {count, example}] of census.entries()) {
    if (!count) { assert.equal(example, null); continue; }
    const [a,b,c] = example;
    assert.equal(+rows[a][b] + +rows[a][c] + +rows[b][c], edges);
  }
});

test('slot drawing, filled plate and reopened drawing round trip deterministically', t => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-plates-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  for (const p of ['desk/items','graphs']) mkdirSync(join(dir,p), {recursive:true});
  const item = {item_id:'r001', spec:{n:5,s:3,t:3}, detail:{tier:'starter'}};
  writeFileSync(join(dir,'desk/items/r001.json'), JSON.stringify(item));
  const read = name => readFileSync(join(dir,'thumbs',name),'utf8');
  makeThumbs(dir);
  const ghost = read('slot-r001.svg');
  assert.match(ghost, /starter/i);
  assert.match(ghost, /R\(3,3\)/);
  writeFileSync(join(dir,'graphs/r001.json'), JSON.stringify(samples[0]));
  makeThumbs(dir);
  const plate = read('r001.svg');
  assert.notEqual(plate,ghost);
  assert.equal(read('slot-r001.svg'),plate);
  assert.equal(Buffer.byteLength(plate) < 20000,true);
  makeThumbs(dir,{check:true});
  unlinkSync(join(dir,'graphs/r001.json'));
  makeThumbs(dir);
  assert.equal(read('slot-r001.svg'),ghost);
  assert.throws(() => read('r001.svg'), {code:'ENOENT'});
});
