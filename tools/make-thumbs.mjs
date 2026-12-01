// Render directly from matrix rows and base item targets, without a browser or index.
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { circleLayout, parseMatrix, PUBLISHED_BOUNDS } from '../src/viewer.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const tiers = new Set(['starter','standard','showcase']);
const itemName = /^r(?:00[1-9]|0[1-9]\d|1[01]\d|120)\.json$/;
const read = file => JSON.parse(readFileSync(file,'utf8'));

// Paths keep even a 30-vertex plate below the file budget.
function chordPath(pairs, points) {
  return pairs.map(([a,b]) => `M${points[a].x} ${points[a].y}L${points[b].x} ${points[b].y}`).join('');
}
// Each stored sequence follows three successive edges of an induced path in
// a calibration graph. A reopened or new target can use a single path sketch.
const studies = read(new URL('./slot-paths.json', import.meta.url));

function studyEdges(id, n, s, t) {
  const study = studies[id];
  const sameTarget = study && study.target[0] === n && study.target[1] === s && study.target[2] === t;
  const sketch = n < 4 ? [0, 1, 2] : [0, Math.floor(n/3), n-1, Math.floor(2*n/3)];
  const paths = sameTarget ? study.paths : [sketch];
  const segments = new Map();
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const pair = [path[i-1],path[i]].sort((a,b) => a-b);
      segments.set(pair.join(','), pair);
    }
  }
  return [...segments.values()];
}

function matrix(rows) {
  const marks = [];
  for (const [y,row] of rows.entries()) {
    for (const run of row.matchAll(/1+/g)) marks.push(`M${run.index} ${y + 0.5}h${run[0].length}`);
  }
  return `<svg x="129" y="21" width="44" height="44" viewBox="0 0 ${rows.length} ${rows.length}"><rect width="100%" height="100%" fill="#d9ddce"/><path d="${marks.join('')}" stroke="#254d40" fill="none"/></svg>`;
}

function render(item, rows) {
  const {item_id:id, spec:{n,s,t}, detail:{tier}} = item;
  if (!tiers.has(tier)) throw new Error(`Unknown tier for ${id}`);
  const parsed = rows ? parseMatrix(rows) : null;
  if (parsed && parsed.n !== n) throw new Error(`Vertex count differs for ${id}`);
  const points = circleLayout(n,55,55,41);
  const bound = PUBLISHED_BOUNDS.find(b => b.s === s && b.t === t)?.value;
  if (!bound) throw new Error(`Missing published bound for ${id}`);

  const edges = parsed ? parsed.edges : studyEdges(id,n,s,t);
  const dots = points.map(p => `<circle cx="${p.x}" cy="${p.y}" r="${n > 18 ? 1.7 : 2.4}"/>`).join('');
  const label = rows ? `${id} · ${edges.length} edges` : `${id} · ${tier}`;
  const right = rows ? matrix(rows) : `<text x="115" y="38" font-size="14">R(${s},${t})</text>
  <path d="M115 54h68" stroke="#c4c9ba" stroke-width="4"/><path d="M115 54h${(68*n/(bound-1)).toFixed(2)}" stroke="#986129" stroke-width="4"/>
  <text x="115" y="71" font-size="11">${n} of ${bound-1}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 108" role="img">
<title>${id} · ${rows ? 'Graph and adjacency matrix' : `${tier} path study, target R(${s},${t}) greater than ${n}`}</title>
<rect width="200" height="108" fill="#f1f0e4"/>
<circle cx="55" cy="55" r="41" fill="none" stroke="#a9b5a2" stroke-dasharray="1 3"/>
<path d="${chordPath(edges,points)}" fill="none" stroke="${rows ? '#385c4b' : '#7b8878'}" stroke-width="${edges.length>70 ? 0.65 : 1.3}" ${rows ? '' : 'stroke-dasharray="3 2"'}/>
<g fill="#ead9a6" stroke="#254636" stroke-width="1.2">${dots}</g>
<g fill="#264638" font-family="monospace">${right}
<text x="150" y="90" text-anchor="middle" font-size="10">${label}</text></g></svg>\n`;
}

export function makeThumbs(root = ROOT, {check=false} = {}) {
  const output = join(root,'thumbs');
  const files = new Map();
  for (const file of readdirSync(join(root,'desk/items')).filter(f => itemName.test(f)).sort()) {
    const item = read(join(root,'desk/items',file));
    const id = file.slice(0,-5);
    if (id !== item.item_id) throw new Error(`Mismatched item id in ${file}`);
    const graph = join(root,'graphs',file);
    const rows = existsSync(graph) ? read(graph).rows : null;
    const svg = render(item,rows);
    if (Buffer.byteLength(svg) >= 20000) throw new Error(`Oversized plate for ${id}`);
    if (rows) files.set(`${id}.svg`,svg);
    files.set(`slot-${id}.svg`,svg);
  }
  if (!check) mkdirSync(output,{recursive:true});
  for (const [file,svg] of files) {
    const path = join(output,file);
    if (existsSync(path) && readFileSync(path,'utf8') === svg) continue;
    if (check) throw new Error(`Stale or missing thumbs/${file}`);
    writeFileSync(path,svg);
  }
  for (const file of readdirSync(output)) {
    if (/^(slot-)?r\d{3}\.svg$/.test(file) && !files.has(file)) {
      if (check) throw new Error(`Obsolete thumbs/${file}`);
      unlinkSync(join(output,file));
    }
  }
  return files.size;
}

if (import.meta.main) console.log(`${makeThumbs(ROOT,{check:process.argv.includes('--check')})} atlas plates`);
