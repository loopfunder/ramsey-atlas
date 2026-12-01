// Tests for the static Ramsey Atlas browser viewer modules and HTML structure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { samples } from '../src/samples.js';
import {
  isAtlasId,
  parseMatrix,
  circleLayout,
  proofText,
  summarizeBounds,
  describeGraph,
} from '../src/viewer.js';
import { loadAtlas } from '../src/main.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('parseMatrix computes exact edges, non-edges, neighbors and degrees', () => {
  const parsed = parseMatrix(samples[0].rows);
  assert.equal(parsed.n, 5);
  assert.equal(parsed.edges.length, 5);
  assert.equal(parsed.nonEdges.length, 5);
  assert.equal(parsed.minDeg, 2);
  assert.equal(parsed.maxDeg, 2);
  assert.deepEqual(parsed.neighbors[0], [1, 4]);
  assert.deepEqual(parsed.nonNeighbors[0], [2, 3]);

  assert.throws(() => parseMatrix(['01', '10']));
  assert.throws(() => parseMatrix(['100', '000', '000']));
  assert.throws(() => parseMatrix(['010', '000', '000']));
});

test('circleLayout places n vertices evenly around a circle starting at top', () => {
  const pts = circleLayout(4, 100, 100, 50);
  assert.equal(pts.length, 4);
  assert.deepEqual({ x: pts[0].x, y: pts[0].y }, { x: 100, y: 50 });
  assert.deepEqual({ x: pts[1].x, y: pts[1].y }, { x: 150, y: 100 });
  assert.deepEqual({ x: pts[2].x, y: pts[2].y }, { x: 100, y: 150 });
  assert.deepEqual({ x: pts[3].x, y: pts[3].y }, { x: 50, y: 100 });
});

test('proofText, summarizeBounds and screen-reader describeGraph produce accurate mathematical text', () => {
  const s = samples[2];
  const parsed = parseMatrix(s.rows);
  assert.match(proofText(s), /Proves R\(3, 5\) > 13/);
  const descG = describeGraph(s, parsed, false);
  const descC = describeGraph(s, parsed, true);
  assert.match(descG, /13 vertices/);
  assert.match(descG, /26 edges/);
  assert.match(descG, /4-regular/);
  assert.match(descC, /52 edges/);
  assert.match(descC, /8-regular/);

  const summary = summarizeBounds(samples);
  assert.equal(summary.length, 7);
  const r35 = summary.find((r) => r.s === 3 && r.t === 5);
  assert.equal(r35.best.id, 'r003');
  assert.equal(r35.best.n, 13);
  assert.equal(r35.count, 1);
});

test('loadAtlas validates fetched index.json and falls back safely on bad data', async () => {
  const okFetch = async (url) => {
    assert.equal(url, './graphs/index.json');
    return { ok: true, json: async () => ({ version: 1, graphs: samples }) };
  };
  const loaded = await loadAtlas(okFetch);
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.graphs.length, 3);
  assert.equal(loaded.graphs[0].parsed.n, 5);

  const badFetch = async () => ({ ok: true, json: async () => ({ graphs: [{ ...samples[0], edges: 999 }] }) });
  const fallback = await loadAtlas(badFetch);
  assert.equal(fallback.fallback, true);
  assert.equal(fallback.graphs.length, 3);

  assert.equal(isAtlasId('r001'), true);
  assert.equal(isAtlasId('r120'), true);
  assert.equal(isAtlasId('r000'), false);
  assert.equal(isAtlasId('r121'), false);
});

test('index.html uses only relative asset URLs and links to loopfunder.com/help-build/ramsey-atlas', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /href="\.\/src\/style\.css"/);
  assert.match(html, /src="\.\/src\/main\.js"/);
  assert.match(html, /href="https:\/\/loopfunder\.com\/help-build\/ramsey-atlas"/);
  assert.ok(!/<(?:script|link)[^>]+(?:href|src)="\//i.test(html), 'no root-relative asset URLs');
  assert.ok(!/<(?:script|link)[^>]+(?:href|src)="https?:\/\//i.test(html), 'no CDN or external scripts/styles');
});
