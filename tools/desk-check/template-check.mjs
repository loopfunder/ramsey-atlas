// The project's own check, called by tools/desk-check/local.mjs.
// CI calls graph.mjs directly with the same functions.
// Copies are compared with the graphs/ folder and specs are read from
// desk/items/ of the checkout it runs in, leaving out the slot being checked.
import { join, basename } from 'node:path';
import { checkGraph, publicationSpec, loadSpec, loadExistingFingerprints, statsSummary } from './graph.mjs';

export async function runTemplateCheck({ text, itemId, path, root, publishing = false }) {
  const specsDir = join(root, 'desk', 'items');
  let spec, existing;
  try {
    spec = publishing ? publicationSpec(specsDir, itemId, text) : loadSpec(specsDir, itemId);
    existing = loadExistingFingerprints(join(root, 'graphs'), specsDir, { skipName: basename(path) });
  } catch (e) {
    return { stage: 'graph', accepted: false, item_id: itemId, reason: e.message };
  }
  const r = checkGraph(text, { expectedId: itemId, spec, existing });
  for (const e of r.errors) console.log(`  - ${e}`);
  if (r.stats) {
    console.log(`  stats: R(${r.stats.s}, ${r.stats.t}) > ${r.stats.n}, ${r.stats.edges} edges, degrees ${r.stats.min_deg}..${r.stats.max_deg} (${r.stats.clique_nodes} + ${r.stats.indep_nodes} nodes)`);
  }
  return {
    stage: 'graph',
    accepted: r.ok,
    item_id: itemId,
    reason: r.errors[0],
    summary: statsSummary(itemId, r.stats),
  };
}
