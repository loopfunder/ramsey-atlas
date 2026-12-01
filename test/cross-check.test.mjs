// Independent cross-check for the Ramsey verifier and 1-WL fingerprint.
//
// This test writes a second, deliberately simple brute-force implementation
// of clique and independent-set detection directly on the 0/1 character rows
// (zero bitsets, zero pruning) and compares it against the checker's bitset
// verifier on 600+ generated small random graphs, plus all seed graphs,
// permutation invariance on 100 graphs, and hand-made adversarial cases.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  parseGraph,
  verifyRamsey,
  findClique,
  colorRefinementFingerprint,
  graphFingerprints,
} from '../tools/desk-check/lib/ramsey.mjs';
import { checkGraph, loadSpec } from '../tools/desk-check/graph.mjs';

// Deliberately simple, independent brute-force clique/independent-set finder.
// Enumerates all k-subsets of {0..n-1} directly against rows[i][j] === want.
function bruteForceHasSubset(rows, k, want) {
  const n = rows.length;
  const pick = [];
  function dfs(start) {
    if (pick.length === k) return true;
    const remNeeded = k - pick.length;
    for (let v = start; v <= n - remNeeded; v++) {
      let ok = true;
      for (let i = 0; i < pick.length; i++) {
        if (rows[pick[i]][v] !== want) {
          ok = false;
          break;
        }
      }
      if (ok) {
        pick.push(v);
        if (dfs(v + 1)) return true;
        pick.pop();
      }
    }
    return false;
  }
  return dfs(0);
}

// Deterministic PRNG for reproducible test cases.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randomGraphRows(rand, n, edgeProb) {
  const m = Array.from({ length: n }, () => new Array(n).fill('0'));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (rand() < edgeProb) {
        m[i][j] = '1';
        m[j][i] = '1';
      }
    }
  }
  return m.map((r) => r.join(''));
}

function randomPermutation(rand, n) {
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

function permuteRows(rows, perm) {
  return perm.map((i) => perm.map((j) => rows[i][j]).join(''));
}

test('every seed graph in graphs/ agrees with the independent brute-force verifier', () => {
  const graphsUrl = new URL('../graphs/', import.meta.url);
  const itemsDir = new URL('../desk/items/', import.meta.url).pathname;
  const names = readdirSync(graphsUrl).filter((n) => /^r[0-9]{3}\.json$/.test(n)).sort();
  assert.ok(names.length >= 3);
  for (const name of names) {
    const id = name.slice(0, 4);
    const { rows } = JSON.parse(readFileSync(new URL(`../graphs/${name}`, import.meta.url), 'utf8'));
    const spec = loadSpec(itemsDir, id);
    assert.equal(rows.length, spec.n, name);
    assert.equal(bruteForceHasSubset(rows, spec.s, '1'), false, `${name}: brute force must find no K_${spec.s}`);
    assert.equal(bruteForceHasSubset(rows, spec.t, '0'), false, `${name}: brute force must find no I_${spec.t}`);
    const res = verifyRamsey(parseGraph(rows), spec.s, spec.t);
    assert.equal(res.ok, true, name);
  }
});

test('on 1200+ generated small random graphs, the bitset verifier agrees 100% with brute-force subset search', () => {
  const rand = rng(20261201);
  // Mix of (n, s, t, p) chosen so we get plenty of passing witnesses AND clique/indep failures.
  const configs = [
    [5, 3, 3, 0.50],
    [6, 3, 4, 0.35],
    [7, 3, 4, 0.34],
    [8, 3, 5, 0.28],
    [8, 4, 4, 0.50],
    [9, 4, 4, 0.48],
    [10, 4, 5, 0.45],
    [11, 4, 5, 0.42],
  ];

  let total = 0;
  let passed = 0;
  let failedClique = 0;
  let failedIndep = 0;

  for (let i = 0; i < 1500; i++) {
    const [n, s, t, p] = configs[i % configs.length];
    const rows = randomGraphRows(rand, n, p);
    const graph = parseGraph(rows);

    const bfHasClique = bruteForceHasSubset(rows, s, '1');
    const bfHasIndep = bruteForceHasSubset(rows, t, '0');

    // Cross-check findClique directly on both G and G-complement
    const gotClique = findClique(graph.adj, n, s);
    const gotIndep = findClique(graph.compAdj, n, t);
    assert.equal(gotClique.budgetExceeded, false);
    assert.equal(gotIndep.budgetExceeded, false);
    assert.equal(gotClique.found, bfHasClique, `case ${i} K_${s} mismatch`);
    assert.equal(gotIndep.found, bfHasIndep, `case ${i} I_${t} mismatch`);

    // Independently verify every returned witness vertex set directly on rows
    if (gotClique.found) {
      assert.equal(gotClique.clique.length, s);
      for (let a = 0; a < s; a++) {
        for (let b = a + 1; b < s; b++) {
          assert.equal(rows[gotClique.clique[a]][gotClique.clique[b]], '1');
        }
      }
    }
    if (gotIndep.found) {
      assert.equal(gotIndep.clique.length, t);
      for (let a = 0; a < t; a++) {
        for (let b = a + 1; b < t; b++) {
          assert.equal(rows[gotIndep.clique[a]][gotIndep.clique[b]], '0');
        }
      }
    }

    // Cross-check verifyRamsey combined verdict
    const verdict = verifyRamsey(graph, s, t);
    const bfOk = !bfHasClique && !bfHasIndep;
    assert.equal(verdict.ok, bfOk, `case ${i} verdict mismatch`);
    if (bfOk) passed++;
    else if (bfHasClique) {
      assert.equal(verdict.reason, 'clique');
      failedClique++;
    } else {
      assert.equal(verdict.reason, 'independent_set');
      failedIndep++;
    }
    total++;
  }

  assert.equal(total, 1500);
  // Make sure the random sample meaningfully exercised ALL THREE outcomes.
  assert.ok(passed >= 150, `expected >=150 passing witnesses, got ${passed}`);
  assert.ok(failedClique >= 150, `expected >=150 clique failures, got ${failedClique}`);
  assert.ok(failedIndep >= 100, `expected >=100 independent-set failures, got ${failedIndep}`);
});

test('1-WL colour-refinement fingerprint is 100% invariant under random vertex permutations on 120 graphs', () => {
  const rand = rng(998244353);
  for (let i = 0; i < 120; i++) {
    const n = 5 + (i % 16); // n = 5..20
    const p = 0.2 + 0.6 * rand();
    const rows = randomGraphRows(rand, n, p);
    const perm = randomPermutation(rand, n);
    const permRows = permuteRows(rows, perm);

    const g1 = parseGraph(rows);
    const g2 = parseGraph(permRows);
    assert.equal(
      colorRefinementFingerprint(g1.adj, n),
      colorRefinementFingerprint(g2.adj, n),
      `permutation invariance failed on case ${i} (n=${n})`,
    );
    assert.deepEqual(graphFingerprints(g1), graphFingerprints(g2));
  }
});

test('adversarial hand-made cases covering every rejection rule', () => {
  const c5 = ['01001', '10100', '01010', '00101', '10010'];
  const spec5 = { n: 5, s: 3, t: 3 };
  const wrap = (obj) => JSON.stringify(obj);

  // 1. Valid C5 passes
  assert.equal(checkGraph(wrap({ id: 'r001', title: 'C5', rows: c5 }), { expectedId: 'r001', spec: spec5 }).ok, true);

  // 2. Hand-made adversarial failures for every rule:
  const cases = [
    ['malformed JSON', '{bad', spec5, /JSON/],
    ['duplicate JSON key', '{"id":"r001","id":"r001","title":"x","rows":[]}', spec5, /duplicate/],
    ['prototype pollution key', '{"__proto__":{},"id":"r001","title":"x","rows":[]}', spec5, /forbidden/],
    ['unknown extra field', wrap({ id: 'r001', title: 'x', rows: c5, cheat: true }), spec5, /unknown key/],
    ['URL in title', wrap({ id: 'r001', title: 'https://spam.example', rows: c5 }), spec5, /URL/],
    ['escaped URL in note', '{"id":"r001","title":"x","author_note":"\\u0068ttp://a.b","rows":["01001","10100","01010","00101","10010"]}', spec5, /URL/],
    ['bidi control char in title', wrap({ id: 'r001', title: 'hi\u202e', rows: c5 }), spec5, /bidi|control/],
    ['mismatched id', wrap({ id: 'r002', title: 'C5', rows: c5 }), spec5, /id/],
    ['wrong vertex count', wrap({ id: 'r001', title: 'C5', rows: c5 }), { n: 6, s: 3, t: 4 }, /requires exactly 6/],
    ['self-loop on diagonal', wrap({ id: 'r001', title: 'Loop', rows: ['11001', '10100', '01010', '00101', '10010'] }), spec5, /diagonal/],
    ['asymmetric matrix', wrap({ id: 'r001', title: 'Dir', rows: ['01101', '10100', '01010', '00101', '10010'] }), spec5, /symmetric/],
    ['bad alphabet character', wrap({ id: 'r001', title: 'Char', rows: ['0x001', '10100', '01010', '00101', '10010'] }), spec5, /only '0' and '1'/],
    ['hidden K3 triangle', wrap({ id: 'r001', title: 'Tri', rows: ['01101', '10100', '11010', '00101', '10010'] }), spec5, /K3 clique/],
    ['hidden I3 independent set', wrap({ id: 'r001', title: 'Ind', rows: ['01000', '10100', '01010', '00101', '00010'] }), spec5, /independent set of size 3/],
  ];

  for (const [label, text, spec, re] of cases) {
    const r = checkGraph(text, { expectedId: 'r001', spec });
    assert.equal(r.ok, false, `must reject: ${label}`);
    assert.match(r.errors.join(' | '), re, label);
  }

  // Budget rejection
  const overBudget = checkGraph(wrap({ id: 'r001', title: 'C5', rows: c5 }), { expectedId: 'r001', spec: spec5, maxNodes: 1 });
  assert.equal(overBudget.ok, false);
  assert.match(overBudget.errors[0], /budget|too large to verify/);

  // Relabelled copy rejection
  const g5 = parseGraph(c5);
  const existing = [{ name: 'r001.json', n: 5, s: 3, t: 3, ...graphFingerprints(g5) }];
  const relabelled = permuteRows(c5, [2, 4, 1, 3, 0]);
  const copyRes = checkGraph(wrap({ id: 'r002', title: 'Copy', rows: relabelled }), { expectedId: 'r002', spec: spec5, existing });
  assert.equal(copyRes.ok, false);
  assert.match(copyRes.errors[0], /fingerprint/);
});
