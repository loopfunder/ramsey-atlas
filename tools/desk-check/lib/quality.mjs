import { popcount32 } from './ramsey.mjs';

export const QUALITY_TIERS = Object.freeze({
  starter: { maxComponents: 1, minDegree: 2, minPaths: 5, minSeparation: 1, minDistance: 4 },
  standard: { maxComponents: 1, minDegree: 3, minPaths: 32, minSeparation: 1, minDistance: 4 },
  showcase: { maxComponents: 1, minDegree: 4, minPaths: 96, minSeparation: 2, minDistance: 6 },
});

export function degreeProfile(graph) {
  return Array.from(graph.degrees).sort((a,b) => b-a);
}

export function profileDistance(a, b) {
  let distance = Math.abs(a.length - b.length);
  for (let i = 0; i < Math.max(a.length, b.length); i++) distance += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return distance;
}

// Each of at most 30 vertices is expanded exactly once.
function components(adj) {
  let unseen = (1 << adj.length) - 1;
  let count = 0;
  while (unseen) {
    let frontier = unseen & -unseen;
    unseen ^= frontier;
    count++;
    while (frontier) {
      const next = frontier & -frontier;
      const reachable = adj[31 - Math.clz32(next)] & unseen;
      unseen ^= reachable;
      frontier = (frontier ^ next) | reachable;
    }
  }
  return count;
}

// n <= 30. Visit at most 435 pairs and 27,405 four-vertex subsets.
// A four-vertex subgraph with degrees 1,1,2,2 must be a path.
export function measureQuality(graph) {
  const { adj, n } = graph;
  let paths = 0;
  let separation = n;
  let closestPair = [];
  for (let a = 0; a < n; a++) {
    for (let b = a+1; b < n; b++) {
      const difference = popcount32((adj[a] ^ adj[b]) & ~(1 << a) & ~(1 << b));
      if (difference < separation) {
        separation = difference;
        closestPair = [a, b];
      }
      for (let c = b+1; c < n; c++) {
        for (let d = c+1; d < n; d++) {
          const mask = (1 << a) | (1 << b) | (1 << c) | (1 << d);
          const degrees = [a,b,c,d].map(v => popcount32(adj[v] & mask));
          if (degrees.filter(v => v === 1).length === 2 && degrees.filter(v => v === 2).length === 2) paths++;
        }
      }
    }
  }
  return { components: components(adj), complementComponents: components(graph.compAdj), degree: Math.min(graph.minDeg, n - 1 - graph.maxDeg), paths, separation, closestPair };
}
