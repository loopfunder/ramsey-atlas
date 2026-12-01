// Pure graph parsing, geometry, summary and screen-reader description helpers
// for the Ramsey Atlas browser viewer. No DOM dependencies so this module can
// be unit-tested directly under Node.

export const PUBLISHED_BOUNDS = [
  { s: 3, t: 3, value: 6 },
  { s: 3, t: 4, value: 9 },
  { s: 3, t: 5, value: 14 },
  { s: 3, t: 6, value: 18 },
  { s: 3, t: 7, value: 23 },
  { s: 4, t: 4, value: 18 },
  { s: 4, t: 5, value: 25 },
];

export function isAtlasId(id) {
  return typeof id === 'string' && /^r[0-9]{3}$/.test(id)
    && Number(id.slice(1)) >= 1 && Number(id.slice(1)) <= 120;
}

export function validText(value, limit) {
  return typeof value === 'string' && [...value].length <= limit;
}

// Parses and validates a symmetric zero-diagonal 0/1 adjacency matrix.
export function parseMatrix(rows) {
  if (!Array.isArray(rows) || rows.length < 3 || rows.length > 30) {
    throw new Error('Invalid matrix size');
  }
  const n = rows.length;
  const edges = [];
  const nonEdges = [];
  const neighbors = Array.from({ length: n }, () => []);
  const nonNeighbors = Array.from({ length: n }, () => []);

  for (let i = 0; i < n; i++) {
    if (typeof rows[i] !== 'string' || rows[i].length !== n) {
      throw new Error('Invalid row length');
    }
    if (rows[i][i] !== '0') throw new Error('Diagonal must be 0');
    for (let j = 0; j < n; j++) {
      const ch = rows[i][j];
      if (ch !== '0' && ch !== '1') throw new Error('Invalid cell');
      if (j > i) {
        if (rows[j][i] !== ch) throw new Error('Matrix must be symmetric');
        if (ch === '1') {
          edges.push([i, j]);
          neighbors[i].push(j);
          neighbors[j].push(i);
        } else {
          nonEdges.push([i, j]);
          nonNeighbors[i].push(j);
          nonNeighbors[j].push(i);
        }
      }
    }
  }

  const degrees = neighbors.map((list) => list.length);
  const minDeg = Math.min(...degrees);
  const maxDeg = Math.max(...degrees);
  return { n, edges, nonEdges, neighbors, nonNeighbors, degrees, minDeg, maxDeg };
}

// Places n vertices evenly around a circle of radius r centered at (cx, cy),
// starting at the top (12 o'clock) and proceeding clockwise.
export function circleLayout(n, cx = 160, cy = 160, r = 118) {
  const points = [];
  for (let i = 0; i < n; i++) {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
    points.push({
      v: i,
      x: Number((cx + r * Math.cos(angle)).toFixed(2)),
      y: Number((cy + r * Math.sin(angle)).toFixed(2)),
      lx: Number((cx + (r + 18) * Math.cos(angle)).toFixed(2)),
      ly: Number((cy + (r + 18) * Math.sin(angle)).toFixed(2)),
    });
  }
  return points;
}

export function proofText(entry) {
  return `Proves R(${entry.s}, ${entry.t}) > ${entry.n}: ${entry.n} vertices with no clique of size ${entry.s} in G and no independent set of size ${entry.t} in G (no clique of size ${entry.t} in its complement).`;
}

export function summarizeBounds(graphs) {
  return PUBLISHED_BOUNDS.map(({ s, t, value }) => {
    const matching = graphs.filter((g) => g.s === s && g.t === t);
    let best = null;
    for (const g of matching) {
      if (!best || g.n > best.n) best = g;
    }
    return { s, t, value, best, count: matching.length };
  });
}

export function describeGraph(entry, parsed, isComplement = false) {
  const name = isComplement ? `Complement of ${entry.title}` : entry.title;
  const edgeCount = isComplement ? parsed.nonEdges.length : parsed.edges.length;
  const forbid = isComplement
    ? `no clique of size ${entry.t} (proving no independent set of size ${entry.t} in G)`
    : `no clique of size ${entry.s}`;
  const lists = isComplement ? parsed.nonNeighbors : parsed.neighbors;
  const degs = lists.map((l) => l.length);
  const minD = Math.min(...degs);
  const maxD = Math.max(...degs);
  const degSummary = minD === maxD ? `${minD}-regular` : `degrees from ${minD} to ${maxD}`;
  const vertexLines = lists.map((adj, v) =>
    `Vertex ${v} (degree ${adj.length}): joined to ${adj.length ? adj.join(', ') : 'none'}.`
  );
  return `${name}. ${entry.n} vertices arranged on a circle, ${edgeCount} edges, ${degSummary}, with ${forbid}. ${proofText(entry)} ${vertexLines.join(' ')}`;
}

// Count the four induced graphs on three vertices. At 30 vertices this visits
// 4,060 triples; one real example per occupied class fits on the reading desk.
export function tripleCensus(rows) {
  const classes = Array.from({length: 4}, () => ({ count: 0, example: null }));
  for (let a = 0; a < rows.length; a++) {
    for (let b = a + 1; b < rows.length; b++) {
      for (let c = b + 1; c < rows.length; c++) {
        const motif = classes[Number(rows[a][b]) + Number(rows[a][c]) + Number(rows[b][c])];
        motif.count++;
        motif.example ??= [a,b,c];
      }
    }
  }
  return classes;
}
