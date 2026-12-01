import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkGraph, loadExistingFingerprints, loadSpec } from '../tools/desk-check/graph.mjs';

// Inspect every subset directly on the submitted strings. Empty and complete
// induced subgraphs determine the two forbidden sizes without a graph search.
function oracle(rows, s, t) {
  for (let subset = 1; subset < 2 ** rows.length; subset++) {
    const vertices = rows.flatMap((_, i) => (subset & (1 << i)) ? [i] : []);
    if (vertices.length !== s && vertices.length !== t) continue;
    let edges = 0;
    for (const [index, u] of vertices.entries()) {
      for (const v of vertices.slice(index + 1)) edges += Number(rows[u][v]);
    }
    const pairs = vertices.length * (vertices.length - 1) / 2;
    if ((vertices.length === s && edges === pairs) || (vertices.length === t && edges === 0)) return false;
  }
  return true;
}

function matrix(n, nextEdge) {
  const rows = Array.from({ length: n }, () => Array(n).fill('0'));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) rows[i][j] = rows[j][i] = nextEdge() ? '1' : '0';
  }
  return rows.map(row => row.join(''));
}

test('whole checker agrees with an independent subset census for 1,536 generated graphs', context => {
  let state = 978561234;
  let accepted = 0;
  for (let i = 0; i < 1536; i++) {
    const n = 5 + (i % 4);
    const s = 3 + (Math.floor(i / 4) % 2);
    const t = 3 + (Math.floor(i / 8) % 3);
    const rows = matrix(n, () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state >= 0x80000000;
    });
    const actual = checkGraph(JSON.stringify({ id: 'r004', title: 'Graph census', rows }), {
      expectedId: 'r004', spec: { n, s, t }, existing: [],
    });
    const expected = oracle(rows, s, t);
    assert.equal(actual.ok, expected, 'case ' + i);
    if (actual.ok) accepted++;
  }
  context.diagnostic(accepted + ' valid witnesses; ' + (1536 - accepted) + ' graphs with forbidden subsets');
  assert.ok(accepted > 100 && accepted < 1400, 'the census contains both verdicts');
});

test('the complete contributor example passes with the real item and other seeds', t => {
  const format = readFileSync(new URL('../docs/FORMAT.md', import.meta.url), 'utf8');
  const source = format.match(/```json\n([\s\S]*?)\n```/)[1];
  const id = JSON.parse(source).id;
  const directory = mkdtempSync(join(tmpdir(), 'ramsey-seeds-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const seed of ['r001', 'r002', 'r003']) {
    if (seed !== id) copyFileSync(`graphs/${seed}.json`, join(directory, seed + '.json'));
  }
  const result = checkGraph(source, {
    expectedId: id, spec: loadSpec('desk/items', id), existing: loadExistingFingerprints(directory, 'desk/items'),
  });
  assert.equal(result.ok, true, result.errors.join(' '));
  assert.equal(result.stats.n, JSON.parse(source).rows.length);
});

test('honest Unicode text and exactly 4096 bytes remain valid at both ends of the format', () => {
  const rows = JSON.parse(readFileSync(new URL('../graphs/r001.json', import.meta.url))).rows;
  for (const id of ['r001', 'r120']) {
    for (const [title, author_note] of [['A', ''], ['𐐀'.repeat(60), '𐐀'.repeat(200)]]) {
      const source = JSON.stringify({ id, title, author_note, rows });
      const padded = source + ' '.repeat(4096 - Buffer.byteLength(source));
      const result = checkGraph(padded, { expectedId: id, spec: { n: 5, s: 3, t: 3 }, existing: [] });
      assert.equal(result.ok, true, result.errors.join(' '));
      assert.equal(result.stats.bytes, 4096);
    }
  }
});

test('a missing trusted item specification yields a maintainer diagnostic', () => {
  assert.throws(() => loadExistingFingerprints('graphs', 'test/no-such-item-directory'),
    /base graph r001\.json.*item spec/);
});
