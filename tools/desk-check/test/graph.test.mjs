// Hostile and rule-by-rule tests for the Ramsey graph checker. A graph file is
// data only; the checker must reject anything outside docs/FORMAT.md or the
// base item spec before a person or the site ever sees it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, copyFileSync, cpSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkGraph, loadSpec, loadExistingFingerprints, LIMITS } from '../graph.mjs';
import { parseGraph, verifyRamsey, graphFingerprints } from '../lib/ramsey.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const GRAPH_CLI = join(ROOT, 'tools', 'desk-check', 'graph.mjs');

// Valid 7-vertex witness for R(3, 4) > 7 (9 edges, no K3, no I4).
const SAMPLE_ROWS = [
  '0100100',
  '1010010',
  '0101001',
  '0010100',
  '1001010',
  '0100101',
  '0010010',
];

const SAMPLE_SPEC = { n: 7, s: 3, t: 4 };

const base = () => ({
  id: 'r004',
  title: 'Test witness',
  rows: SAMPLE_ROWS,
});

const check = (graph, { id = 'r004', spec = SAMPLE_SPEC, existing, maxNodes } = {}) =>
  checkGraph(typeof graph === 'string' ? graph : JSON.stringify(graph), { expectedId: id, spec, existing, maxNodes });

const rejects = (graph, pattern, opts = {}) => {
  const r = check(graph, opts);
  assert.equal(r.ok, false, `expected rejection for ${typeof graph === 'string' ? graph.slice(0, 80) : JSON.stringify(graph).slice(0, 120)}`);
  if (pattern) assert.match(r.errors.join(' | '), pattern);
  for (const e of r.errors) assert.ok(!e.includes('\n'), 'errors are one line');
  return r;
};

function permuteRows(rows, perm) {
  return perm.map((i) => perm.map((j) => rows[i][j]).join(''));
}

function complementRows(rows) {
  const n = rows.length;
  return rows.map((row, i) => [...row].map((ch, j) => (i === j ? '0' : ch === '1' ? '0' : '1')).join(''));
}

test('the three seed graphs are accepted against their base items and each other', t => {
  const graphsDir = mkdtempSync(join(tmpdir(), 'ramsey-seed-'));
  t.after(() => rmSync(graphsDir, { recursive: true, force: true }));
  for (const id of ['r001','r002','r003']) copyFileSync(join(ROOT, 'graphs', id+'.json'), join(graphsDir,id+'.json'));
  const itemsDir = join(ROOT, 'desk', 'items');
  const files = readdirSync(graphsDir).filter((f) => /^r[0-9]{3}\.json$/.test(f)).sort();
  assert.ok(files.includes('r001.json') && files.includes('r002.json') && files.includes('r003.json'));
  for (const f of files) {
    const id = f.slice(0, 4);
    const spec = loadSpec(itemsDir, id);
    const existing = loadExistingFingerprints(graphsDir, itemsDir, { skipName: f });
    const r = checkGraph(readFileSync(join(graphsDir, f), 'utf8'), { expectedId: id, spec, existing });
    assert.equal(r.ok, true, `${f}: ${r.errors.join('; ')}`);
    assert.equal(r.stats.n, spec.n);
    assert.equal(r.stats.s, spec.s);
    assert.equal(r.stats.t, spec.t);
  }
});

test('a valid witness graph is accepted with exact stats', () => {
  const r = check(base());
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.equal(r.stats.n, 7);
  assert.equal(r.stats.s, 3);
  assert.equal(r.stats.t, 4);
  assert.equal(r.stats.edges, 9);
  assert.equal(r.stats.non_edges, 12);
  assert.equal(r.stats.min_deg, 2);
  assert.equal(r.stats.max_deg, 3);
});

test('the JSON example in docs/FORMAT.md parses and verifies cleanly against its item spec', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'FORMAT.md'), 'utf8');
  const blocks = [...doc.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(blocks.length >= 1, 'docs/FORMAT.md has a json example');
  for (const text of blocks) {
    const id = JSON.parse(text).id;
    const spec = loadSpec(join(ROOT, 'desk', 'items'), id);
    const r = checkGraph(text, { expectedId: id, spec });
    assert.equal(r.ok, true, r.errors.join('; '));
  }
});

test('not JSON, trailing data and the wrong top-level type', () => {
  rejects('{"id": "r004",', /JSON/);
  rejects(JSON.stringify(base()) + ' {}', /JSON/);
  rejects('[]', /object/);
  rejects('"r004"', /object/);
  rejects('null', /object/);
});

test('nesting bombs, duplicate keys, forbidden keys and unknown keys', () => {
  rejects('['.repeat(5000) + ']'.repeat(5000), /nesting|JSON|large/);
  rejects('{"id":"r004","id":"r005","title":"x","rows":[]}', /duplicate/);
  rejects('{"__proto__":{"ok":true},"id":"r004","title":"x","rows":[]}', /forbidden key/);
  rejects('{"constructor":{},"id":"r004","title":"x","rows":[]}', /forbidden key/);
  rejects('{"prototype":{},"id":"r004","title":"x","rows":[]}', /forbidden key/);
  rejects('{"id":"r004","title":"x","rows":[],"extra":1}', /unknown key/);
});

test('files over 4096 bytes are rejected', () => {
  const text = JSON.stringify(base()) + ' '.repeat(LIMITS.maxBytes);
  rejects(text, /4096|large/);
});

test('no URLs anywhere, even escaped', () => {
  for (const title of ['see https://evil.example', 'www.evil.example', 'javascript:alert(1)', 'data:text/html,x', '//evil.example/x', 'visit evil.com']) {
    rejects({ ...base(), title }, /URL/);
  }
  rejects({ ...base(), author_note: 'ftp://files.example/x' }, /URL/);
  rejects(JSON.stringify(base()).replace('"Test witness"', '"\\u0068ttps:\\/\\/evil.example"'), /URL/);
});

test('id must be valid and equal expectedId', () => {
  rejects({ ...base(), id: 'r005' }, /id/);
  rejects(base(), /id/, { id: 'r005' });
  rejects({ ...base(), id: 'k004' }, /id/);
  rejects({ ...base(), id: 'r000' }, /id/);
  rejects({ ...base(), id: 'r121' }, /id/);
});

test('title and author_note validation (length, blank, control/bidi/zero-width)', () => {
  rejects({ ...base(), title: '' }, /title/);
  rejects({ ...base(), title: '   ' }, /title/);
  rejects({ ...base(), title: 'a'.repeat(61) }, /title/);
  rejects({ ...base(), title: 'bad\u202etitle' }, /control|invisible|bidi/);
  rejects({ ...base(), title: 'bad\u200btitle' }, /control|invisible|bidi/);
  rejects({ ...base(), title: 'bad\x07title' }, /control|invisible|bidi/);
  rejects({ ...base(), author_note: 'b'.repeat(201) }, /author_note/);
  rejects({ ...base(), author_note: 'bad\u2066note' }, /control|invisible|bidi/);
  rejects({ ...base(), author_note: 123 }, /author_note/);
});

test('matrix structure rules: type, size, alphabet, zero diagonal, symmetry', () => {
  rejects({ ...base(), rows: '010' }, /list of strings/);
  rejects({ ...base(), rows: ['01', '10'] }, /between 3 and 30/);
  rejects({ ...base(), rows: Array(31).fill('0'.repeat(31)) }, /between 3 and 30/);
  // Wrong row length (non-square)
  const ragged = SAMPLE_ROWS.slice();
  ragged[2] = '010100';
  rejects({ ...base(), rows: ragged }, /length/);
  // Invalid character
  const badChar = SAMPLE_ROWS.slice();
  badChar[0] = '0200100';
  rejects({ ...base(), rows: badChar }, /only '0' and '1'/);
  // Non-zero diagonal (self-loop)
  const selfLoop = SAMPLE_ROWS.slice();
  selfLoop[3] = '0011100';
  rejects({ ...base(), rows: selfLoop }, /diagonal/);
  // Asymmetric matrix
  const asym = SAMPLE_ROWS.slice();
  asym[0] = '0110100'; // (0,2)=1 while (2,0)=0
  rejects({ ...base(), rows: asym }, /symmetric/);
  // Valid simple graph, wrong vertex count for spec
  rejects({
    id: 'r004',
    title: 'Five cycle',
    rows: ['01001', '10100', '01010', '00101', '10010'],
  }, /5 vertices.*requires exactly 7/);
});

test('rejects graphs containing a forbidden K_s clique and reports exact vertices', () => {
  // Add edge (0, 2) to SAMPLE_ROWS -> creates triangle {0, 1, 2}!
  const withTri = SAMPLE_ROWS.map((r) => [...r]);
  withTri[0][2] = '1';
  withTri[2][0] = '1';
  const r = rejects({ ...base(), rows: withTri.map((x) => x.join('')) }, /K3 clique on vertices \[0, 1, 2\]/);
  assert.equal(r.stats, null);

  // Complete graph on 7 vertices definitely has a K3
  const complete = Array.from({ length: 7 }, (_, i) => Array.from({ length: 7 }, (_, j) => (i === j ? '0' : '1')).join(''));
  rejects({ ...base(), rows: complete }, /K3 clique/);
});

test('rejects graphs containing a forbidden I_t independent set and reports exact vertices', () => {
  // Empty graph on 7 vertices has independent set [0, 1, 2, 3]
  const empty = Array.from({ length: 7 }, () => '0'.repeat(7));
  rejects({ ...base(), rows: empty }, /independent set of size 4 on vertices \[0, 1, 2, 3\]/);

  // Remove edges (0, 4), (1, 5), (2, 6) from SAMPLE_ROWS -> leaves path P7 with independent set [0, 2, 4, 6]
  const sparse = SAMPLE_ROWS.map((r) => [...r]);
  for (const [u, v] of [[0, 4], [1, 5], [2, 6]]) {
    sparse[u][v] = '0';
    sparse[v][u] = '0';
  }
  rejects({ ...base(), rows: sparse.map((x) => x.join('')) }, /independent set of size 4 on vertices \[0, 2, 4, 6\]/);
});

test('budget exhaustion is ALWAYS a rejection (too large to verify), never a pass', () => {
  const r = rejects(base(), /budget.*too large to verify/, { maxNodes: 2 });
  assert.equal(r.ok, false);
});

test('copy check rejects exact copies, vertex relabellings, complements (when s==t), and copies of stronger merged witnesses', () => {
  const g7 = parseGraph(SAMPLE_ROWS);
  const { fp, compFp } = graphFingerprints(g7);
  const existing = [{ name: 'r001.json', n: 7, s: 3, t: 4, fp, compFp }];

  // Exact copy rejected
  rejects(base(), /colour-refinement fingerprint.*r001\.json/, { existing });

  // Vertex relabelling rejected
  const perm = [4, 2, 6, 0, 5, 1, 3];
  rejects({ ...base(), rows: permuteRows(SAMPLE_ROWS, perm) }, /colour-refinement fingerprint.*r001\.json/, { existing });

  // Copying a stronger witness (e.g. R(3,4;7) copied into R(3,5;7)) is also rejected!
  rejects(base(), /colour-refinement fingerprint.*r001\.json/, {
    spec: { n: 7, s: 3, t: 5 },
    existing,
  });

  // Complement rejection when s === t (R(4,4) at n=10):
  // Build a non-self-complementary R(4,4;10) graph (delete 7 vertices from Paley(17)? Even simpler:
  // use an R(4,4;10) graph with asymmetric edge count so G and G^c have different degrees!).
  const paley17 = (() => {
    const s = new Set([1, 2, 4, 8, 9, 13, 15, 16]);
    return Array.from({ length: 17 }, (_, i) => Array.from({ length: 17 }, (_, j) => (i !== j && s.has((j - i + 17) % 17)) ? '1' : '0').join(''));
  })();
  // Take 10 vertices [0,1,2,3,4,5,6,7,8,9] -> induced subgraph of Paley(17) has 26 edges (comp has 19 edges), so fp != compFp!
  const sub10 = paley17.slice(0, 10).map((r) => r.slice(0, 10));
  const comp10 = complementRows(sub10);
  const g10 = parseGraph(sub10);
  const g10c = parseGraph(comp10);
  assert.notEqual(graphFingerprints(g10).fp, graphFingerprints(g10c).fp, 'sub10 and its complement have different edge counts');
  assert.equal(verifyRamsey(g10, 4, 4).ok, true);
  assert.equal(verifyRamsey(g10c, 4, 4).ok, true);

  const existing10 = [{ name: 'r009.json', n: 10, s: 4, t: 4, ...graphFingerprints(g10) }];
  rejects(
    { id: 'r010', title: 'Flipped complement', rows: comp10 },
    /complement of graphs\/r009\.json/,
    { id: 'r010', spec: { n: 10, s: 4, t: 4 }, existing: existing10 },
  );

  // A structurally different R(3,4;7) graph is ACCEPTED even with existing present!
  // Remove edge (0, 4) from SAMPLE_ROWS -> still no K3 and no I4, now 8 edges and distinct 1-WL fingerprint!
  const alt = SAMPLE_ROWS.map((r) => [...r]);
  alt[0][4] = '0';
  alt[4][0] = '0';
  const altRows = alt.map((x) => x.join(''));
  const altRes = check({ ...base(), rows: altRows }, { existing });
  assert.equal(altRes.ok, true, altRes.errors.join('; '));
  assert.equal(altRes.stats.edges, 8);

  // An existing graph on same n with incomparable (s, t) does NOT falsely block
  const incomparableExisting = [{ name: 'r099.json', n: 7, s: 4, t: 3, fp, compFp }];
  const okRes = check(base(), { existing: incomparableExisting });
  assert.equal(okRes.ok, true, okRes.errors.join('; '));
});

test('local.mjs accepts all three seed graphs and prints ACCEPTED', t => {
  const root = mkdtempSync(join(tmpdir(), 'ramsey-local-seeds-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, 'tools', 'desk-check'), join(root, 'tools', 'desk-check'), { recursive: true });
  cpSync(join(ROOT, 'desk'), join(root, 'desk'), { recursive: true });
  mkdirSync(join(root, 'graphs'));
  for (const id of ['r001', 'r002', 'r003']) {
    copyFileSync(join(ROOT, 'graphs', id + '.json'), join(root, 'graphs', id + '.json'));
  }
  for (const id of ['r001', 'r002', 'r003']) {
    const r = spawnSync(process.execPath, ['tools/desk-check/local.mjs', `graphs/${id}.json`], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 0, `${id}: ${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, new RegExp(`^ACCEPTED: ${id} \\(n=\\d+, no K\\d+, no I\\d+, \\d+ edges\\)$`, 'm'));
  }
});

test('graph CLI rejects missing --existing or --specs in --gate mode', () => {
  const root = mkdtempSync(join(tmpdir(), 'desk-graph-cli-'));
  try {
    writeFileSync(join(root, 'submission.json'), JSON.stringify(base()));
    writeFileSync(join(root, 'gate.json'), JSON.stringify({ kind: 'add', path: 'graphs/r004.json', item_id: 'r004', file: 'submission.json' }));
    const r1 = spawnSync(process.execPath, [GRAPH_CLI, '--gate', join(root, 'gate.json'), '--out', root], { encoding: 'utf8' });
    assert.notEqual(r1.status, 0);
    assert.match(r1.stdout, /--existing/);
    const existingDir = join(root, 'existing');
    mkdirSync(existingDir);
    const r2 = spawnSync(process.execPath, [GRAPH_CLI, '--gate', join(root, 'gate.json'), '--existing', existingDir, '--out', root], { encoding: 'utf8' });
    assert.notEqual(r2.status, 0);
    assert.match(r2.stdout, /--specs/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
