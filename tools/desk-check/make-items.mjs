#!/usr/bin/env node
// Generates the work item files in desk/items/ (r001.json to r033.json):
// three seed documentation items (r001 to r003) and thirty open work items
// in three tiers of ten (r004 to r033).
//   node tools/desk-check/make-items.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KNOWN_RAMSEY } from './lib/ramsey.mjs';

import { QUALITY_TIERS } from './lib/quality.mjs';
import { studies } from './page-studies.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ITEMS_DIR = join(ROOT, 'desk', 'items');

// Published small Ramsey numbers:
//   R(3,3)=6, R(3,4)=9, R(3,5)=14, R(3,6)=18, R(3,7)=23, R(4,4)=18, R(4,5)=25
// Every item sets n < R(s, t). Items closer to R(s, t) are in higher tiers.
export const SEED_SPECS = [
  { id: 'r001', title: 'Seed witness: R(3, 3) > 5', points: 1, spec: { n: 5, s: 3, t: 3 } },
  { id: 'r002', title: 'Seed witness: R(3, 4) > 8', points: 3, spec: { n: 8, s: 3, t: 4 } },
  { id: 'r003', title: 'Seed witness: R(3, 5) > 13', points: 6, spec: { n: 13, s: 3, t: 5 } },
];

export const OPEN_SPECS = [
  // Tier 1 (r004..r013): 1 point — warm-ups well below each Ramsey number
  { id: 'r004', tier: 1, title: 'A warm-up: R(3, 4) > 7', points: 1, spec: { n: 7, s: 3, t: 4 } },
  { id: 'r005', tier: 1, title: 'A warm-up: R(3, 5) > 9', points: 1, spec: { n: 9, s: 3, t: 5 } },
  { id: 'r006', tier: 1, title: 'A warm-up: R(3, 5) > 10', points: 1, spec: { n: 10, s: 3, t: 5 } },
  { id: 'r007', tier: 1, title: 'A warm-up: R(3, 6) > 11', points: 1, spec: { n: 11, s: 3, t: 6 } },
  { id: 'r008', tier: 1, title: 'A warm-up: R(3, 6) > 12', points: 1, spec: { n: 12, s: 3, t: 6 } },
  { id: 'r009', tier: 1, title: 'A warm-up: R(4, 4) > 10', points: 1, spec: { n: 10, s: 4, t: 4 } },
  { id: 'r010', tier: 1, title: 'A warm-up: R(4, 4) > 11', points: 1, spec: { n: 11, s: 4, t: 4 } },
  { id: 'r011', tier: 1, title: 'A warm-up: R(3, 7) > 14', points: 1, spec: { n: 14, s: 3, t: 7 } },
  { id: 'r012', tier: 1, title: 'A warm-up: R(3, 7) > 15', points: 1, spec: { n: 15, s: 3, t: 7 } },
  { id: 'r013', tier: 1, title: 'A warm-up: R(4, 5) > 15', points: 1, spec: { n: 15, s: 4, t: 5 } },

  // Tier 2 (r014..r023): 3 points — closer to the published bound
  { id: 'r014', tier: 2, title: 'Closer to the bound: R(3, 5) > 11', points: 3, spec: { n: 11, s: 3, t: 5 } },
  { id: 'r015', tier: 2, title: 'Closer to the bound: R(3, 5) > 12', points: 3, spec: { n: 12, s: 3, t: 5 } },
  { id: 'r016', tier: 2, title: 'Closer to the bound: R(3, 6) > 14', points: 3, spec: { n: 14, s: 3, t: 6 } },
  { id: 'r017', tier: 2, title: 'Closer to the bound: R(3, 6) > 15', points: 3, spec: { n: 15, s: 3, t: 6 } },
  { id: 'r018', tier: 2, title: 'Closer to the bound: R(4, 4) > 13', points: 3, spec: { n: 13, s: 4, t: 4 } },
  { id: 'r019', tier: 2, title: 'Closer to the bound: R(4, 4) > 14', points: 3, spec: { n: 14, s: 4, t: 4 } },
  { id: 'r020', tier: 2, title: 'Closer to the bound: R(3, 7) > 17', points: 3, spec: { n: 17, s: 3, t: 7 } },
  { id: 'r021', tier: 2, title: 'Closer to the bound: R(3, 7) > 18', points: 3, spec: { n: 18, s: 3, t: 7 } },
  { id: 'r022', tier: 2, title: 'Closer to the bound: R(4, 5) > 18', points: 3, spec: { n: 18, s: 4, t: 5 } },
  { id: 'r023', tier: 2, title: 'Closer to the bound: R(4, 5) > 19', points: 3, spec: { n: 19, s: 4, t: 5 } },

  // Tier 3 (r024..r033): 6 points — at or right next to the Ramsey edge
  { id: 'r024', tier: 3, title: 'At the Ramsey edge: R(3, 6) > 16', points: 6, spec: { n: 16, s: 3, t: 6 } },
  { id: 'r025', tier: 3, title: 'At the Ramsey edge: R(3, 6) > 17', points: 6, spec: { n: 17, s: 3, t: 6 } },
  { id: 'r026', tier: 3, title: 'At the Ramsey edge: R(4, 4) > 15', points: 6, spec: { n: 15, s: 4, t: 4 } },
  { id: 'r027', tier: 3, title: 'At the Ramsey edge: R(4, 4) > 16', points: 6, spec: { n: 16, s: 4, t: 4 } },
  { id: 'r028', tier: 3, title: 'At the Ramsey edge: R(4, 4) > 17', points: 6, spec: { n: 17, s: 4, t: 4 } },
  { id: 'r029', tier: 3, title: 'At the Ramsey edge: R(3, 7) > 20', points: 6, spec: { n: 20, s: 3, t: 7 } },
  { id: 'r030', tier: 3, title: 'At the Ramsey edge: R(3, 7) > 21', points: 6, spec: { n: 21, s: 3, t: 7 } },
  { id: 'r031', tier: 3, title: 'At the Ramsey edge: R(4, 5) > 22', points: 6, spec: { n: 22, s: 4, t: 5 } },
  { id: 'r032', tier: 3, title: 'At the Ramsey edge: R(4, 5) > 23', points: 6, spec: { n: 23, s: 4, t: 5 } },
  { id: 'r033', tier: 3, title: 'At the Ramsey edge: R(4, 5) > 24', points: 6, spec: { n: 24, s: 4, t: 5 } },
];

function makeItem({ id, title, points, spec }) {
  const slotPath = `graphs/${id}.json`;
  const bound = KNOWN_RAMSEY[`${spec.s},${spec.t}`];
  if (!bound || spec.n >= bound) {
    throw new Error(`invalid Ramsey target (${spec.n}, ${spec.s}, ${spec.t}) for ${id}`);
  }
  const tier = { 1: 'starter', 3: 'standard', 6: 'showcase' }[points];
  const { n, s, t } = spec;
  const quality = { ...QUALITY_TIERS[tier] };
  if (tier === 'starter' && n > 5) quality.minPaths = n + 1;
  const { minDegree, minPaths, minSeparation, minDistance } = quality;
  const summary = studies[id];
  const effort = {
    starter: { minutes: 8, model: 'light', why: 'Try a short cycle with chords, then check independent sets and resolve repeated neighbourhoods.' },
    standard: { minutes: 20, model: 'standard', why: 'Search for a witness, inspect the complement and adjust the wiring to clear the degree and distance checks.' },
    showcase: { minutes: 45, model: 'heavy', why: 'Near the extremal order, start with a strong construction and verify pair separation without introducing a forbidden set.' },
  }[tier];
  const needs = [
    `Use ${n} vertices with no clique of size ${s} and no independent set of size ${t}.`,
    'Both the graph and its complement must be connected.',
    `Give every vertex at least ${minDegree} neighbours in each of the graph and its complement.`,
    `Include at least ${minPaths} four-vertex sets that induce a path of three edges.`,
    `For each vertex pair, find at least ${minSeparation} other ${minSeparation === 1 ? 'vertex' : 'vertices'} joined to exactly one member.`,
    `Reach degree-profile distance ${minDistance} from every accepted graph, or its slot minimum if higher.`,
  ];
  const detail = { summary, tier, effort, preview: `thumbs/slot-${id}.svg`, needs };
  const brief = [
    summary,
    `For this ${tier} page, prove R(${s}, ${t}) > ${n}. The known Ramsey number is ${bound}.`,
    needs.join(' '),
    `Write only ${slotPath}. Set id to ${id}, choose a title and encode the graph as ${n} symmetric binary rows with a zero diagonal. You can add a short author_note about your construction.`,
    `Read docs/FORMAT.md and docs/QUALITY.md. Run node tools/desk-check/local.mjs ${slotPath} and title the pull request ${id}.`,
  ].join('\n\n');
  const acceptance = [
    `The ${tier} check reads one valid graph at ${slotPath} under the 4,096-byte cap.`,
    ...needs,
    `The exact search must finish within its budget and the graph must clear the colour-refinement copy check. Running node tools/desk-check/local.mjs ${slotPath} must print a final line beginning with ACCEPTED.`,
  ].join(' ');

  return {
    item_id: id,
    title,
    brief,
    acceptance,
    slot_path: slotPath,
    check_kind: 'auto',
    points,
    depends_on: [],
    spec: { ...spec, quality },
    detail,
  };
}

export function buildAllItems() {
  return [...SEED_SPECS, ...OPEN_SPECS].map(makeItem);
}

function main() {
  mkdirSync(ITEMS_DIR, { recursive: true });
  const items = buildAllItems();
  for (const item of items) {
    writeFileSync(join(ITEMS_DIR, `${item.item_id}.json`), `${JSON.stringify(item, null, 2)}\n`);
  }
  console.log(`wrote ${items.length} item files to desk/items/`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
