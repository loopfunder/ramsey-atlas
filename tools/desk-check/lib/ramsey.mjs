// Exact small-graph Ramsey witness verifier and 1-WL colour-refinement
// fingerprint. Node 22 standard library only, zero dependencies, pure data.
//
// A simple graph on n vertices is represented as an n x n symmetric 0/1 matrix
// with zero diagonal. For target parameters (n, s, t):
//   - no K_s: no s vertices all mutually joined ('1')
//   - no I_t: no t vertices all mutually unjoined ('0'), i.e. no K_t in the
//     complement graph.
//
// Bitset representation: n <= 30, so vertex masks fit in unsigned 30-bit
// integers (bits 0..29, never touching the 32-bit sign bit).
import { createHash } from 'node:crypto';

export const MIN_N = 3;
export const MAX_N = 30;
export const MIN_CLIQUE = 3;
export const MAX_CLIQUE = 10;
export const DEFAULT_MAX_NODES = 2_000_000;

// Published exact small Ramsey numbers R(s, t) used by this atlas.
export const KNOWN_RAMSEY = Object.freeze({
  '3,3': 6,
  '3,4': 9,
  '3,5': 14,
  '3,6': 18,
  '3,7': 23,
  '4,4': 18,
  '4,5': 25,
});

export function popcount32(x) {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

// Lowest set bit index for a positive 30-bit integer (1 <= x < 2^30).
export function lsbIndex(x) {
  return 31 - Math.clz32(x & -x);
}

// Parses and validates rows of an n x n adjacency matrix for a simple graph.
// Throws a plain one-line Error on any violation.
export function parseGraph(rows) {
  if (!Array.isArray(rows)) throw new Error('rows must be a list of strings');
  const n = rows.length;
  if (n < MIN_N || n > MAX_N) {
    throw new Error(`graph must have between ${MIN_N} and ${MAX_N} vertices (got ${n})`);
  }
  for (let i = 0; i < n; i++) {
    if (typeof rows[i] !== 'string') throw new Error(`row ${i} must be a string`);
    if (rows[i].length !== n) {
      throw new Error(`row ${i} has length ${rows[i].length}, expected ${n}`);
    }
    for (let j = 0; j < n; j++) {
      const ch = rows[i][j];
      if (ch !== '0' && ch !== '1') {
        throw new Error(`invalid character at row ${i}, column ${j}; only '0' and '1' are allowed`);
      }
    }
  }
  for (let i = 0; i < n; i++) {
    if (rows[i][i] !== '0') {
      throw new Error(`diagonal entry at (${i}, ${i}) must be '0' (no self-loops)`);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (rows[i][j] !== rows[j][i]) {
        throw new Error(`matrix is not symmetric at (${i}, ${j}) and (${j}, ${i})`);
      }
    }
  }

  const adj = new Int32Array(n);
  const compAdj = new Int32Array(n);
  const degrees = new Int32Array(n);
  const allMask = (1 << n) - 1;
  let edges = 0;

  for (let i = 0; i < n; i++) {
    let mask = 0;
    const row = rows[i];
    for (let j = 0; j < n; j++) {
      if (row[j] === '1') mask |= 1 << j;
    }
    adj[i] = mask;
    compAdj[i] = (allMask ^ mask) & ~(1 << i);
    const d = popcount32(mask);
    degrees[i] = d;
    edges += d;
  }
  edges /= 2;
  const totalPairs = (n * (n - 1)) / 2;
  const nonEdges = totalPairs - edges;
  let minDeg = n;
  let maxDeg = 0;
  for (let i = 0; i < n; i++) {
    if (degrees[i] < minDeg) minDeg = degrees[i];
    if (degrees[i] > maxDeg) maxDeg = degrees[i];
  }

  return {
    n,
    rows: rows.slice(),
    adj,
    compAdj,
    degrees,
    edges,
    nonEdges,
    minDeg,
    maxDeg,
  };
}

// Exact budgeted bitset search for any clique of size `k` in the graph given by
// adjacency bitmasks `adj` on `n` vertices.
//
// Soundness:
// - Every k-clique has a unique ascending vertex order v_0 < v_1 < ... < v_{k-1}.
// - At each step, `candidates` holds all vertices > last picked vertex that are
//   adjacent to every vertex already in the partial clique.
// - Pruning when popcount32(candidates) < need is 100% exact: you cannot pick
//   `need` vertices from fewer than `need` candidates.
// - Explicit work budget `maxNodes`: if exceeded, returns { found: false, budgetExceeded: true }.
export function findClique(adj, n, k, { maxNodes = DEFAULT_MAX_NODES } = {}) {
  if (!Number.isInteger(k) || k < 1) throw new Error('clique size k must be a positive integer');
  if (!Number.isInteger(maxNodes) || maxNodes < 1) throw new Error('maxNodes must be a positive integer');
  if (k > n) return { found: false, clique: null, nodes: 0, budgetExceeded: false };

  const allMask = (1 << n) - 1;
  if (k === 1) return { found: true, clique: [0], nodes: 1, budgetExceeded: false };

  const chosen = new Int32Array(k);
  let nodes = 0;
  let budgetExceeded = false;

  function search(candidates, depth, need) {
    nodes++;
    if (nodes > maxNodes) {
      budgetExceeded = true;
      return false;
    }
    if (need === 1) {
      if (candidates !== 0) {
        chosen[depth] = lsbIndex(candidates);
        return true;
      }
      return false;
    }
    let rem = candidates;
    // Fast-fail if total candidates cannot supply `need` vertices.
    let count = popcount32(rem);
    while (count >= need) {
      const bit = rem & -rem;
      const v = 31 - Math.clz32(bit);
      rem ^= bit;
      count--;
      const next = rem & adj[v];
      if (popcount32(next) >= need - 1) {
        chosen[depth] = v;
        if (search(next, depth + 1, need - 1)) return true;
        if (budgetExceeded) return false;
      }
    }
    return false;
  }

  const found = search(allMask, 0, k);
  if (budgetExceeded) {
    return { found: false, clique: null, nodes, budgetExceeded: true };
  }
  if (!found) {
    return { found: false, clique: null, nodes, budgetExceeded: false };
  }
  return { found: true, clique: Array.from(chosen), nodes, budgetExceeded: false };
}

// Independently verifies a claimed clique or independent set directly on rows.
export function verifyWitnessSet(rows, vertices, wantChar) {
  if (!Array.isArray(vertices) || vertices.length === 0) return false;
  const n = rows.length;
  for (let i = 0; i < vertices.length; i++) {
    const u = vertices[i];
    if (!Number.isInteger(u) || u < 0 || u >= n) return false;
    if (i > 0 && u <= vertices[i - 1]) return false;
    for (let j = i + 1; j < vertices.length; j++) {
      const v = vertices[j];
      if (!Number.isInteger(v) || v < 0 || v >= n) return false;
      if (rows[u][v] !== wantChar || rows[v][u] !== wantChar) return false;
    }
  }
  return true;
}

// Proves that `graph` has no K_s (clique of size s) and no I_t (independent set
// of size t). Uses an explicit node budget split across the two searches.
export function verifyRamsey(graph, s, t, { maxNodes = DEFAULT_MAX_NODES } = {}) {
  const cliqueRes = findClique(graph.adj, graph.n, s, { maxNodes });
  if (cliqueRes.budgetExceeded) {
    return { ok: false, reason: 'budget', phase: 'clique', cliqueNodes: cliqueRes.nodes, indepNodes: 0 };
  }
  if (cliqueRes.found) {
    if (!verifyWitnessSet(graph.rows, cliqueRes.clique, '1')) {
      throw new Error('internal error: found clique failed independent verification');
    }
    return { ok: false, reason: 'clique', witness: cliqueRes.clique, cliqueNodes: cliqueRes.nodes, indepNodes: 0 };
  }

  const indepRes = findClique(graph.compAdj, graph.n, t, { maxNodes });
  if (indepRes.budgetExceeded) {
    return { ok: false, reason: 'budget', phase: 'independent_set', cliqueNodes: cliqueRes.nodes, indepNodes: indepRes.nodes };
  }
  if (indepRes.found) {
    if (!verifyWitnessSet(graph.rows, indepRes.clique, '0')) {
      throw new Error('internal error: found independent set failed independent verification');
    }
    return { ok: false, reason: 'independent_set', witness: indepRes.clique, cliqueNodes: cliqueRes.nodes, indepNodes: indepRes.nodes };
  }

  return {
    ok: true,
    reason: null,
    witness: null,
    cliqueNodes: cliqueRes.nodes,
    indepNodes: indepRes.nodes,
  };
}

// Deterministic 1-WL colour-refinement fingerprint for an adjacency bitmask array.
// Invariant under all n! vertex relabellings. Best-effort isomorphism rejection
// (not a complete graph isomorphism test: for example, any two k-regular graphs
// on n vertices share the same 1-WL fingerprint).
export function colorRefinementFingerprint(adj, n) {
  // Initial colour = vertex degree, then dense-ranked 0..k-1.
  let colors = new Int32Array(n);
  const initDegs = Array.from({ length: n }, (_, i) => popcount32(adj[i]));
  const uniqInit = [...new Set(initDegs)].sort((a, b) => a - b);
  const initMap = new Map(uniqInit.map((d, idx) => [d, idx]));
  for (let i = 0; i < n; i++) colors[i] = initMap.get(initDegs[i]);
  let numColors = uniqInit.length;

  const sigs = new Array(n);
  const neigh = [];

  for (let round = 0; round < n; round++) {
    for (let v = 0; v < n; v++) {
      neigh.length = 0;
      let mask = adj[v];
      while (mask !== 0) {
        const bit = mask & -mask;
        neigh.push(colors[31 - Math.clz32(bit)]);
        mask ^= bit;
      }
      neigh.sort((a, b) => a - b);
      sigs[v] = `${colors[v]}:${neigh.join(',')}`;
    }

    const uniq = [...new Set(sigs)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const nextNum = uniq.length;
    if (nextNum === numColors) break;

    const rank = new Map(uniq.map((s, idx) => [s, idx]));
    const nextColors = new Int32Array(n);
    for (let v = 0; v < n; v++) nextColors[v] = rank.get(sigs[v]);
    colors = nextColors;
    numColors = nextNum;
  }

  // Canonical representation of the stable equitable partition:
  // for each colour class c, its multiplicity and its neighbour-colour multiset.
  const classCounts = new Int32Array(numColors);
  const classProfile = new Array(numColors);
  for (let v = 0; v < n; v++) {
    const c = colors[v];
    classCounts[c]++;
    if (classProfile[c] === undefined) {
      neigh.length = 0;
      let mask = adj[v];
      while (mask !== 0) {
        const bit = mask & -mask;
        neigh.push(colors[31 - Math.clz32(bit)]);
        mask ^= bit;
      }
      neigh.sort((a, b) => a - b);
      classProfile[c] = neigh.join(',');
    }
  }

  const parts = [`n=${n}`];
  for (let c = 0; c < numColors; c++) {
    parts.push(`${c}x${classCounts[c]}=[${classProfile[c]}]`);
  }
  const canonical = parts.join('|');
  return createHash('sha256').update(canonical).digest('hex');
}

export function graphFingerprints(graph) {
  return {
    fp: colorRefinementFingerprint(graph.adj, graph.n),
    compFp: colorRefinementFingerprint(graph.compAdj, graph.n),
  };
}
