#!/usr/bin/env node
// Checks one Ramsey witness graph file. Data only: parse, validate matrix,
// prove no K_s and no I_t with a budgeted bitset search, check for copies.
// Nothing in the file is ever executed or rendered here. Format: docs/FORMAT.md.
//
//   node tools/desk-check/graph.mjs graphs/r004.json [--existing graphs] [--specs desk/items]          (local)
//   node base/tools/desk-check/graph.mjs --gate scratch/gate.json --existing base/graphs --specs base/desk/items --out scratch   (CI)
//
// --existing is the folder of graphs already merged (in CI, base/graphs).
// --specs is the folder of work item files (in CI, base/desk/items).
// Both are fixed base paths written in the workflow, never values from the PR.
import { createHash } from 'node:crypto';
import { degreeProfile, measureQuality, profileDistance } from './lib/quality.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { parseStrictJson } from './lib/strict-json.mjs';
import { finish, safeText, summary, decodeUtf8 } from './lib/common.mjs';
import {
  parseGraph,
  verifyRamsey,
  graphFingerprints,
  DEFAULT_MAX_NODES,
  MIN_N,
  MAX_N,
  MIN_CLIQUE,
  MAX_CLIQUE,
} from './lib/ramsey.mjs';

export const LIMITS = Object.freeze({
  maxBytes: 4096,
  titleMax: 60,
  noteMax: 200,
  minN: MIN_N,
  maxN: MAX_N,
  minClique: MIN_CLIQUE,
  maxClique: MAX_CLIQUE,
  maxDepth: 4,
  maxNodes: DEFAULT_MAX_NODES,
});

const TOP_KEYS = new Set(['id', 'title', 'author_note', 'rows']);
const SPEC_KEYS = ['n', 's', 't'];
const ID_RE = /^r(?:00[1-9]|0[1-9][0-9]|1[01][0-9]|120)$/;
const GRAPH_FILE_RE = /^r(?:00[1-9]|0[1-9][0-9]|1[01][0-9]|120)\.json$/;

// Control characters, bidi overrides and zero-width characters.
const BAD_CHARS = new RegExp('[\\x00-\\x1f\\x7f-\\x9f\\u200b-\\u200f\\u202a-\\u202e\\u2028\\u2029\\u2066-\\u2069\\ufeff]');
const URL_PATTERNS = [
  /[a-z][a-z0-9+.-]*:\/\//i,
  /\b(?:data|javascript|vbscript|file|blob|mailto|about|ws|wss):/i,
  /(?:^|[^a-z0-9])\/\/[a-z0-9-]+\./i,
  /\bwww\./i,
  /\b[a-z0-9-]+\.(?:com|net|org|io|ai|dev|app|xyz|co|me|gg|ly|to|sh|info|biz|site|online|link|click|page)\b/i,
];

const hasUrl = (s) => URL_PATTERNS.some((re) => re.test(s));

function visitStrings(value, fn) {
  if (typeof value === 'string') fn(value);
  else if (Array.isArray(value)) value.forEach((v) => visitStrings(v, fn));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) (fn(k), visitStrings(v, fn));
}

function checkText(name, value, max, required, errors) {
  if (value === undefined && !required) return;
  if (typeof value !== 'string') return errors.push(`${name} must be text`);
  if (required && value.trim().length === 0) return errors.push(`${name} must not be empty`);
  if ([...value].length > max) return errors.push(`${name} must be at most ${max} characters`);
  if (BAD_CHARS.test(value)) return errors.push(`${name} contains control, invisible or bidi characters`);
}

// Validates an item's `spec` object. Returns null if valid, else a one-line reason.
export function validateSpec(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return 'missing or invalid item spec';
  const keys = Object.keys(spec).filter(key => key !== 'quality');
  if (keys.length !== SPEC_KEYS.length || !SPEC_KEYS.every((k) => Object.hasOwn(spec, k))) {
    return `item spec must have exact keys ${SPEC_KEYS.join(', ')}`;
  }
  if (!Number.isInteger(spec.s) || spec.s < MIN_CLIQUE || spec.s > MAX_CLIQUE) {
    return `item spec s must be an integer from ${MIN_CLIQUE} to ${MAX_CLIQUE}`;
  }
  if (!Number.isInteger(spec.t) || spec.t < MIN_CLIQUE || spec.t > MAX_CLIQUE) {
    return `item spec t must be an integer from ${MIN_CLIQUE} to ${MAX_CLIQUE}`;
  }
  if (!Number.isInteger(spec.n) || spec.n < MIN_N || spec.n > MAX_N) {
    return `item spec n must be an integer from ${MIN_N} to ${MAX_N}`;
  }
  if (spec.n < Math.max(spec.s, spec.t)) {
    return `item spec n (${spec.n}) must be at least max(s, t) (${Math.max(spec.s, spec.t)})`;
  }
  if (Object.hasOwn(spec, 'quality')) {
    const q = spec.quality;
    const ceilings = { maxComponents: 30, minDegree: 29, minPaths: 27405, minSeparation: 28, minDistance: 900 };
    if (!q || Object.keys(q).length !== Object.keys(ceilings).length || Object.entries(ceilings).some(([k, max]) =>
        !Number.isInteger(q[k]) || q[k] < 1 || q[k] > max)) return 'invalid item quality thresholds';
  }
  return null;
}

// Reads and validates desk/items/<itemId>.json from a fixed base folder.
// Throws a one-line Error if missing or malformed; never defaults.
export function loadSpec(specsDir, itemId) {
  if (!ID_RE.test(itemId ?? '')) throw new Error(`invalid item id "${safeText(itemId, 40)}"`);
  const path = join(specsDir, `${itemId}.json`);
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    throw new Error(`no item spec found at desk/items/${itemId}.json`);
  }
  let item;
  try {
    item = JSON.parse(raw);
  } catch {
    throw new Error(`desk/items/${itemId}.json is not valid JSON`);
  }
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(`desk/items/${itemId}.json must be a JSON object`);
  }
  if (item.item_id !== itemId) {
    throw new Error(`desk/items/${itemId}.json item_id does not match ${itemId}`);
  }
  const specErr = validateSpec(item.spec);
  if (specErr) throw new Error(`desk/items/${itemId}.json: ${specErr}`);
  if (!item.spec.quality) throw new Error(`desk/items/${itemId}.json needs quality thresholds`);
  return item.spec;
}

// Only publication can request the old rule set, and only for exact recorded bytes.
export function publicationSpec(specsDir, itemId, text) {
  const spec = loadSpec(specsDir, itemId);
  const legacy = JSON.parse(readFileSync(join(specsDir, '..', 'legacy.json'), 'utf8'));
  const digest = createHash('sha256').update(text).digest('hex');
  if (legacy[itemId] !== digest) return spec;
  const { n, s, t } = spec;
  return { n, s, t };
}

// Loads 1-WL colour-refinement fingerprints for every existing graph in `dir`,
// optionally skipping `skipName`. Reads each existing graph's (n, s, t) spec
// from `specsDir` when provided.
export function loadExistingFingerprints(dir, specsDir, { skipName } = {}) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (name === skipName || !GRAPH_FILE_RE.test(name)) continue;
    try {
      const data = JSON.parse(readFileSync(join(dir, name), 'utf8'));
      const graph = parseGraph(data?.rows);
      const { fp, compFp } = graphFingerprints(graph);
      const spec = specsDir ? loadSpec(specsDir, name.slice(0, -5)) : null;
      if (spec && spec.n !== graph.n) throw new Error('item spec vertex count differs from the graph');
      out.push({ name, n: graph.n, s: spec?.s ?? null, t: spec?.t ?? null, fp, compFp, degrees: degreeProfile(graph), minDistance: spec?.quality.minDistance ?? 0 });
    } catch (error) {
      throw new Error(`could not verify base graph ${name} or its item spec; ask the maintainer to check the base data`, { cause: error });
    }
  }
  return out;
}

// Parse and validate graph JSON fields + adjacency matrix structure.
// Used both by checkGraph and by the registry index builder.
export function parseGraphData(text, { expectedId } = {}) {
  const errors = [];
  if (typeof text !== 'string') return { ok: false, errors: ['file is not text'], data: null, graph: null, bytes: 0 };
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > LIMITS.maxBytes) {
    return { ok: false, errors: [`file is too large (${bytes} bytes, max ${LIMITS.maxBytes})`], data: null, graph: null, bytes };
  }
  if (hasUrl(text)) errors.push('the file contains a URL; graphs may not reference anything outside themselves');

  let data;
  try {
    data = parseStrictJson(text, { maxDepth: LIMITS.maxDepth, maxLength: LIMITS.maxBytes });
  } catch (e) {
    errors.push(`not valid graph JSON: ${safeText(e.message, 120)}`);
    return { ok: false, errors, data: null, graph: null, bytes };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push('the file must be a JSON object');
    return { ok: false, errors, data: null, graph: null, bytes };
  }
  visitStrings(data, (s) => {
    if (hasUrl(s) && !errors.some((e) => e.includes('URL'))) {
      errors.push('the file contains a URL; graphs may not reference anything outside themselves');
    }
  });
  for (const k of Object.keys(data)) {
    if (!TOP_KEYS.has(k)) errors.push(`unknown key "${safeText(k, 40)}"`);
  }

  if (typeof data.id !== 'string' || !ID_RE.test(data.id)) {
    errors.push('id must be a graph id from r001 to r120');
  } else if (expectedId !== undefined && data.id !== expectedId) {
    errors.push(`id "${data.id}" must equal the file name (${expectedId})`);
  }
  checkText('title', data.title, LIMITS.titleMax, true, errors);
  checkText('author_note', data.author_note, LIMITS.noteMax, false, errors);

  let graph = null;
  try {
    graph = parseGraph(data.rows);
  } catch (e) {
    errors.push(safeText(e.message, 160));
  }

  return { ok: errors.length === 0, errors, data, graph, bytes };
}

// Full check enforcing every rule of docs/FORMAT.md.
// Returns { ok, errors: [one-line strings], stats }.
export function checkGraph(text, { expectedId, spec, existing, maxNodes = LIMITS.maxNodes } = {}) {
  const parsed = parseGraphData(text, { expectedId });
  const errors = [...parsed.errors];
  const done = (stats = null) => ({ ok: errors.length === 0, errors, stats });

  const specErr = validateSpec(spec);
  if (specErr) {
    errors.push(specErr);
    return done();
  }
  if (!parsed.graph || errors.length > 0) return done();

  const graph = parsed.graph;

  // Exact vertex count required by the item spec.
  if (graph.n !== spec.n) {
    errors.push(`graph has ${graph.n} vertices, this item requires exactly ${spec.n}`);
    return done();
  }

  // Exact budgeted bitset search for forbidden K_s and I_t.
  const res = verifyRamsey(graph, spec.s, spec.t, { maxNodes });
  if (!res.ok) {
    if (res.reason === 'budget') {
      errors.push(`graph exceeded the verification budget (${maxNodes} search nodes) and is too large to verify`);
    } else if (res.reason === 'clique') {
      errors.push(`graph contains a K${spec.s} clique on vertices [${res.witness.join(', ')}]`);
    } else if (res.reason === 'independent_set') {
      errors.push(`graph contains an independent set of size ${spec.t} on vertices [${res.witness.join(', ')}]`);
    } else {
      errors.push('graph failed Ramsey verification');
    }
    return done();
  }

  const stats = {
    n: graph.n,
    s: spec.s,
    t: spec.t,
    edges: graph.edges,
    non_edges: graph.nonEdges,
    min_deg: graph.minDeg,
    max_deg: graph.maxDeg,
    clique_nodes: res.cliqueNodes,
    indep_nodes: res.indepNodes,
    bytes: parsed.bytes,
  };

  // Copy check: 1-WL colour-refinement fingerprint against already-merged graphs.
  if (Array.isArray(existing)) {
    const { fp } = graphFingerprints(graph);
    for (const e of existing) {
      if (e.n !== spec.n) continue;
      const directApplies = e.s == null || e.t == null || (e.s <= spec.s && e.t <= spec.t);
      if (directApplies && e.fp === fp) {
        errors.push(`this graph matches the colour-refinement fingerprint of graphs/${safeText(e.name, 40)}; submit a structurally different witness`);
        break;
      }
      const compApplies =
        (e.s == null || e.t == null) ? spec.s === spec.t : (e.t <= spec.s && e.s <= spec.t);
      if (compApplies && e.compFp === fp) {
        errors.push(`this graph matches the colour-refinement fingerprint of the complement of graphs/${safeText(e.name, 40)}; submit a structurally different witness`);
        break;
      }
    }
  }

  if (spec.quality) {
    const { minDegree, minPaths, minSeparation, minDistance, maxComponents } = spec.quality;
    const metrics = measureQuality(graph);
    Object.assign(stats, metrics);
    if (Math.max(metrics.components, metrics.complementComponents) > maxComponents) {
      errors.push(`graph has ${metrics.components} components and its complement has ${metrics.complementComponents}; each needs at most ${maxComponents}`);
    }
    if (metrics.degree < minDegree) errors.push(`minimum degree across graph and complement is ${metrics.degree}; every vertex needs at least ${minDegree} in both`);
    if (metrics.paths < minPaths) errors.push(`${metrics.paths} induced four-vertex paths; this slot needs at least ${minPaths}`);
    if (metrics.separation < minSeparation) errors.push(`vertices ${metrics.closestPair.join(' and ')} differ at ${metrics.separation} other neighbors; every pair needs at least ${minSeparation}`);
    const profile = degreeProfile(graph);
    for (const neighbor of existing ?? []) {
      const threshold = Math.max(minDistance, neighbor.minDistance ?? 0);
      const distance = profileDistance(profile, neighbor.degrees);
      if (distance < threshold) errors.push(`degree-profile distance ${distance} from graphs/${safeText(neighbor.name, 40)}; these slots need at least ${threshold}`);
      const comparableComplement = neighbor.n === graph.n && (neighbor.s == null ||
        (neighbor.t <= spec.s && neighbor.s <= spec.t) || (spec.t <= neighbor.s && spec.s <= neighbor.t));
      if (comparableComplement) {
        const complement = neighbor.degrees.map(d => neighbor.n - 1 - d).reverse();
        const complementDistance = profileDistance(profile, complement);
        if (complementDistance < threshold) errors.push(`degree-profile distance ${complementDistance} from complement of graphs/${safeText(neighbor.name, 40)}; these slots need at least ${threshold}`);
      }
    }
  }

  return done(stats);
}

export function statsSummary(itemId, stats) {
  if (!stats) return itemId;
  const edgeWord = stats.edges === 1 ? 'edge' : 'edges';
  return `${itemId} (n=${stats.n}, no K${stats.s}, no I${stats.t}, ${stats.edges} ${edgeWord})`;
}

export function reportMarkdown(itemId, r) {
  const lines = [`### desk-check: graph ${safeText(itemId, 10)} ${r.ok ? 'accepted' : 'rejected'}`, ''];
  if (r.stats) {
    lines.push('| metric | value |', '|---|---|');
    lines.push(`| bound proved | R(${r.stats.s}, ${r.stats.t}) > ${r.stats.n} |`);
    lines.push(`| vertices | ${r.stats.n} |`);
    lines.push(`| edges / non-edges | ${r.stats.edges} / ${r.stats.non_edges} |`);
    lines.push(`| degree range | ${r.stats.min_deg} to ${r.stats.max_deg} |`);
    lines.push(`| search nodes (K${r.stats.s} / I${r.stats.t}) | ${r.stats.clique_nodes} / ${r.stats.indep_nodes} |`);
    lines.push(`| bytes | ${r.stats.bytes} / ${LIMITS.maxBytes} |`);
  }
  for (const e of r.errors.slice(0, 20)) lines.push(`- ${safeText(e)}`);
  return lines.join('\n');
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      gate: { type: 'string' },
      out: { type: 'string' },
      id: { type: 'string' },
      existing: { type: 'string' },
      specs: { type: 'string' },
    },
  });
  let file, itemId, slotName;
  const out = values.out ? resolve(values.out) : null;
  if (values.gate) {
    const gate = JSON.parse(readFileSync(values.gate, 'utf8'));
    if (gate.kind === 'remove') {
      // The gate proved this is the desk deleting one slot file. There is no
      // file to check, nothing is verified, and nothing from the PR is read here.
      if (typeof gate.path !== 'string' || typeof gate.item_id !== 'string') {
        process.exit(finish(out, { stage: 'graph', accepted: false, reason: 'gate.json for a removal has no path or item id' }));
      }
      const what = `removal of ${safeText(gate.path, 200)} by the desk`;
      summary(`### desk-check: ${what} accepted`);
      process.exit(finish(out, { stage: 'graph', kind: 'remove', accepted: true, item_id: gate.item_id, summary: what }));
    }
    if (gate.kind !== 'add') {
      process.exit(finish(out, { stage: 'graph', accepted: false, reason: 'gate.json has an unknown kind' }));
    }
    if (!values.existing) {
      process.exit(finish(out, { stage: 'graph', accepted: false, reason: 'the graph step was called without --existing (the folder of graphs already merged)' }));
    }
    if (!values.specs) {
      process.exit(finish(out, { stage: 'graph', accepted: false, reason: 'the graph step was called without --specs (the folder of item specs on base)' }));
    }
    file = join(dirname(values.gate), gate.file);
    itemId = gate.item_id;
    slotName = typeof gate.path === 'string' ? basename(gate.path) : undefined;
  } else {
    file = positionals[0];
    itemId = values.id ?? basename(file ?? '', '.json');
    slotName = basename(file ?? '');
  }
  if (!file) {
    console.log('usage: node tools/desk-check/graph.mjs <graph.json> [--id r004] [--existing graphs] [--specs desk/items]');
    process.exit(2);
  }

  const specsDir = values.specs ? resolve(values.specs) : resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'desk', 'items');
  let spec;
  try {
    spec = loadSpec(specsDir, itemId);
  } catch (e) {
    const reason = safeText(e.message, 160);
    summary(`### desk-check: graph ${safeText(itemId, 10)} rejected\n\n- ${reason}`);
    process.exit(finish(out, { stage: 'graph', accepted: false, item_id: itemId, reason }));
  }

  let existing;
  if (values.existing) {
    try {
      existing = loadExistingFingerprints(resolve(values.existing), specsDir, { skipName: slotName });
    } catch (error) {
      const reason = error.code ? 'could not read the folder of existing graphs given with --existing' : error.message;
      process.exit(finish(out, { stage: 'graph', accepted: false, item_id: itemId, reason }));
    }
  }

  const decoded = decodeUtf8(readFileSync(file));
  const r = decoded.reason ? { ok: false, errors: [decoded.reason], stats: null } : checkGraph(decoded.text, { expectedId: itemId, spec, existing });
  summary(reportMarkdown(itemId, r));
  for (const e of r.errors) console.log(`  - ${safeText(e)}`);
  if (r.stats) {
    console.log(`  stats: R(${r.stats.s}, ${r.stats.t}) > ${r.stats.n}, ${r.stats.edges} edges, degrees ${r.stats.min_deg}..${r.stats.max_deg} (${r.stats.clique_nodes} + ${r.stats.indep_nodes} nodes)`);
  }
  process.exit(
    finish(out, {
      stage: 'graph',
      accepted: r.ok,
      item_id: itemId,
      reason: r.errors[0],
      summary: statsSummary(itemId, r.stats),
      stats: r.stats,
    }),
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
