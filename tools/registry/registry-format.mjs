#!/usr/bin/env node
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
// Builds graphs/index.json from the graph files, item specs, and git history.
// The file is never committed: .github/workflows/main.yml builds it when the
// site is deployed, and you build it locally to preview.
//   node tools/registry/build-graphs-index.mjs           write graphs/index.json
//   node tools/registry/build-graphs-index.mjs --check   exit 1 if it would change
//
// Author: the GitHub handle of whoever added the file, taken from the commit
// that added it (git log --diff-filter=A). A graph can be removed by the desk
// and added again later, so the credit comes from the most recent addition:
// the file as it exists now. With squash merges made through the GitHub API
// that commit's author is the pull request author; the handle is read from the
// noreply e-mail when present, otherwise the author name is used if it looks
// like a handle.
//
// A builder without a GitHub account: the desk's GitHub App opens the pull
// request and squash-merges it with the message "Builder: ~name". Only when
// the adding commit was authored by that App (its noreply e-mail) and its
// message has that exact line is the author "~name". The same line in anyone
// else's commit is ignored.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeThumbs } from '../make-thumbs.mjs';
import { checkGraph, publicationSpec } from '../desk-check/graph.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
}

// entries: [{ file: 'r001.json', text, spec, email, name, message }] -> { index, skipped }
export function buildGraphsIndex(entries, items = [], seedIds = []) {
  const byId = new Map(items.map(item => [item.item_id, item]));
  const graphs = [];
  const skipped = [];
  for (const e of [...entries].sort((a, b) => a.file.localeCompare(b.file))) {
    const id = e.file.replace(/\.json$/, '');
    try {
      const res = checkGraph(e.text, { expectedId: id, spec: e.spec });
      if (!res.ok || !res.stats) {
        skipped.push({ file: e.file, reason: res.errors[0] ?? 'invalid graph' });
        continue;
      }
      const data = JSON.parse(e.text);
      graphs.push({
        id,
        ...(byId.has(id) && {tier: byId.get(id).detail.tier}),
        title: data.title,
        author_note: data.author_note ?? '',
        author: authorFrom(e) ?? 'unknown',
        n: res.stats.n,
        s: res.stats.s,
        t: res.stats.t,
        edges: res.stats.edges,
        non_edges: res.stats.non_edges,
        min_deg: res.stats.min_deg,
        max_deg: res.stats.max_deg,
        rows: data.rows,
      });
    } catch (err) {
      skipped.push({ file: e.file, reason: err?.message ?? 'failed to process graph' });
    }
  }
  const filled = new Set([...seedIds, ...graphs.map(graph => graph.id)]);
  const open = items.filter(item => !filled.has(item.item_id));
  return { index: { version: 1, generated_by: 'tools/registry/build-graphs-index.mjs', graphs, open }, skipped };
}

export function serialize(index) {
  return `${JSON.stringify(index, null, 2)}\n`;
}

export function addedBy(file, cwd = ROOT) {
  return addedCredit("graphs/" + file, cwd);
}

export function main() {
  const dir = join(ROOT, 'graphs');
  const specsDir = join(ROOT, 'desk', 'items');
  const files = readdirSync(dir).filter((f) => /^r[0-9]{3}\.json$/.test(f));
  const entries = files.map((file) => {
    const id = file.replace(/\.json$/, '');
    const text = readFileSync(join(dir, file), 'utf8');
    return { file, text, spec: publicationSpec(specsDir, id, text), ...addedBy(file) };
  });
  const items = readdirSync(specsDir).filter(f => /^r[0-9]{3}\.json$/.test(f)).sort()
    .map(f => JSON.parse(readFileSync(join(specsDir, f), 'utf8')));
  const { seedIds } = JSON.parse(readFileSync(join(ROOT, 'desk/kit.json'), 'utf8'));
  const { index, skipped } = buildGraphsIndex(entries, items, seedIds);
  if (skipped.length) throw new Error(`could not publish ${skipped[0].file}: ${skipped[0].reason}`);
  makeThumbs(ROOT, { check: process.argv.includes('--check') });
  const next = serialize(index);
  const target = join(dir, 'index.json');
  let prev = '';
  try {
    prev = readFileSync(target, 'utf8');
  } catch {}
  if (process.argv.includes('--check')) {
    if (prev !== next) {
      console.log('graphs/index.json is out of date');
      process.exit(1);
    }
    return;
  }
  if (prev !== next) writeFileSync(target, next);
  console.log(`graphs/index.json: ${index.graphs.length} graphs${prev === next ? ' (unchanged)' : ''}`);
}
