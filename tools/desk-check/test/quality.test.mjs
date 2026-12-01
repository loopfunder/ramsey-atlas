import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkGraph, loadSpec } from '../graph.mjs';
import { degreeProfile, profileDistance } from '../lib/quality.mjs';
import { parseGraph, verifyRamsey, graphFingerprints } from '../lib/ramsey.mjs';

for (const [tier, id] of [['starter','r009'], ['standard','r018'], ['showcase','r026']]) {
  for (const kind of ['pass','lazy']) {
    test(`${tier} ${kind} calibration witness proves its bound`, () => {
      const text = readFileSync(new URL(`../../../test/fixtures/quality/${tier}-${kind}.json`, import.meta.url), 'utf8');
      const spec = loadSpec('desk/items', id);
      const graph = parseGraph(JSON.parse(text).rows);
      assert.ok(verifyRamsey(graph, spec.s, spec.t).ok);
      const existing = [];
      if (kind === 'lazy' && tier !== 'starter') {
        const reference = JSON.parse(readFileSync(new URL(`../../../test/fixtures/quality/${tier}-pass.json`, import.meta.url)));
        const other = parseGraph(reference.rows);
        existing.push({ name: 'reference.json', n: other.n, s: 4, t: 4,
          degrees: degreeProfile(other), ...graphFingerprints(other) });
      }
      const result = checkGraph(text, {expectedId: id, spec, existing});
      assert.equal(result.ok, kind === 'pass', result.errors.join(' '));
      if (kind === 'lazy') assert.match(result.errors.join(' '), /at least/);
    });
  }
}
test('profile distance aligns high degrees and pads the shorter list with zero', () => {
  assert.equal(profileDistance([4,3,2], [4,2]), 4);
  assert.equal(profileDistance([4,3,2], [4,4,3]), 2);
});

test('the recorded bytes receive historical rules only during publication', async t => {
  const { createHash } = await import('node:crypto');
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { publicationSpec } = await import('../graph.mjs');
  const root = mkdtempSync(join(tmpdir(), 'ramsey-history-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const items = join(root, 'items');
  mkdirSync(items);
  const id = 'r009';
  const spec = loadSpec('desk/items', id);
  const text = readFileSync(new URL('../../../test/fixtures/quality/starter-lazy.json', import.meta.url), 'utf8');
  writeFileSync(join(items, id+'.json'), JSON.stringify({item_id:id,spec}));
  writeFileSync(join(root, 'legacy.json'), JSON.stringify({[id]:createHash('sha256').update(text).digest('hex')}));
  assert.equal(checkGraph(text, {spec: publicationSpec(items, id, text)}).ok, true);
  assert.equal(checkGraph(text, {spec: loadSpec(items, id)}).ok, false);
  assert.equal(checkGraph(text, {spec: publicationSpec(items, id, text + ' ')}).ok, false);
  writeFileSync(join(items, id+'.json'), JSON.stringify({item_id:id,spec:{ n: 10, s: 4, t: 4 }}));
  assert.throws(() => loadSpec(items, id), /quality/);
});

test('both colours must connect and both must contribute distinct neighborhoods', async () => {
  const { measureQuality } = await import('../lib/quality.mjs');
  const n = 10;
  const rows = Array.from({length:n}, (_,i) => Array.from({length:n}, (_,j) => {
    const gap = Math.abs(i-j);
    return Math.floor(i/5) === Math.floor(j/5) && [1,4].includes(gap) ? '1' : '0';
  }).join(''));
  const metrics = measureQuality(parseGraph(rows));
  assert.equal(metrics.components, 2);
  assert.equal(metrics.complementComponents, 1);
  assert.equal(metrics.paths, 10);
  const result = checkGraph(JSON.stringify({id:'r007', title:'Two pentagons',rows}), {
    spec:{...loadSpec('desk/items','r007'), n, s:3, t:5},
  });
  assert.match(result.errors.join(' '), /2 components.*at most 1/);
  assert.match(result.errors.join(' '), /10 induced four-vertex paths/);
});

test('a lower tier must also clear an existing higher distance minimum', () => {
  const text = readFileSync(new URL('../../../test/fixtures/quality/starter-pass.json', import.meta.url), 'utf8');
  const spec = loadSpec('desk/items','r009');
  const graph = parseGraph(JSON.parse(text).rows);
  const degrees = degreeProfile(graph);
  const neighbor = { n:graph.n-1, s:3, t:6, name:'neighbor.json', degrees:degrees.slice(0,-1), minDistance:6 };
  const distance = profileDistance(degrees, neighbor.degrees);
  assert.equal(distance, 4);
  const result = checkGraph(text, {spec,existing:[neighbor]});
  assert.match(result.errors.join(' '), /distance 4.*at least 6/);
});
