import { samples } from './samples.js';
import {
  isAtlasId,
  validText,
  parseMatrix,
  circleLayout,
  proofText,
  summarizeBounds,
  describeGraph,
} from './viewer.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function isCount(v, min, max) {
  return Number.isSafeInteger(v) && v >= min && v <= max;
}

export async function loadAtlas(fetchAtlas = fetch) {
  try {
    const response = await fetchAtlas('./graphs/index.json');
    if (!response.ok) throw new Error('Atlas unavailable');
    const data = await response.json();
    if (!Array.isArray(data?.graphs)) throw new Error('Invalid atlas');

    const ids = new Set();
    const graphs = data.graphs.map((entry) => {
      if (!entry || !isAtlasId(entry.id) || ids.has(entry.id)
        || !validText(entry.title, 60) || !entry.title.trim()
        || (entry.author !== undefined && typeof entry.author !== 'string')
        || (entry.author_note !== undefined && !validText(entry.author_note, 200))
        || !isCount(entry.n, 3, 30)
        || !isCount(entry.s, 3, 10)
        || !isCount(entry.t, 3, 10)) {
        throw new Error('Invalid atlas entry');
      }
      const parsed = parseMatrix(entry.rows);
      if (parsed.n !== entry.n
        || parsed.edges.length !== entry.edges
        || parsed.nonEdges.length !== entry.non_edges) {
        throw new Error('Mismatched graph statistics');
      }
      ids.add(entry.id);
      return { ...entry, parsed };
    });
    return { graphs, fallback: false };
  } catch {
    return {
      graphs: samples.map((sample) => ({ ...sample, parsed: parseMatrix(sample.rows) })),
      fallback: true,
    };
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function renderAuthor(byline, author) {
  byline.replaceChildren();
  const hasHandle = author && /^[a-z0-9-]+$/i.test(author) && author !== 'seed' && author !== 'unknown';
  const name = author === 'seed' ? 'the seed collection' : (!author || author === 'unknown') ? 'an unrecorded contributor' : author.replace(/^~/, '');
  byline.hidden = false;

  const attribution = el(hasHandle ? 'a' : 'span', null, name);
  if (hasHandle) attribution.href = `https://github.com/${author}`;
  byline.append(el('span', null, 'By '), attribution);
}

function buildCircleSvg(parsed, { mode = 'graph', preview = false, selectedVertex = null, onSelectVertex = null } = {}) {
  const size = preview ? 200 : 320;
  const cx = size / 2;
  const cy = size / 2;
  const radius = preview ? 74 : 114;
  const pts = circleLayout(parsed.n, cx, cy, radius);
  const svg = svgEl('svg', {
    viewBox: `0 0 ${size} ${size}`,
    class: preview ? 'circle-svg circle-svg--preview' : 'circle-svg circle-svg--detail',
  });

  // Subtle guiding ring
  svg.append(svgEl('circle', {
    cx,
    cy,
    r: radius,
    class: 'guide-ring',
  }));

  const drawEdges = (pairs, baseClass) => {
    const group = svgEl('g', { class: `edges edges--${baseClass}` });
    for (const [u, v] of pairs) {
      let cls = `edge edge--${baseClass}`;
      if (selectedVertex !== null) {
        cls += (u === selectedVertex || v === selectedVertex) ? ' edge--active' : ' edge--dim';
      }
      group.append(svgEl('line', {
        x1: pts[u].x,
        y1: pts[u].y,
        x2: pts[v].x,
        y2: pts[v].y,
        class: cls,
      }));
    }
    svg.append(group);
  };

  if (mode === 'combined') {
    drawEdges(parsed.nonEdges, 'comp');
    drawEdges(parsed.edges, 'graph');
  } else if (mode === 'complement') {
    drawEdges(parsed.nonEdges, 'comp');
  } else {
    drawEdges(parsed.edges, 'graph');
  }

  const nodeGroup = svgEl('g', { class: 'nodes' });
  const nodeR = preview ? (parsed.n > 16 ? 3 : 4) : (parsed.n > 18 ? 6.5 : 8);

  for (const pt of pts) {
    const isSelected = selectedVertex === pt.v;
    let isNeighbor = false;
    if (selectedVertex !== null && !isSelected) {
      if (mode === 'complement') isNeighbor = parsed.nonNeighbors[selectedVertex].includes(pt.v);
      else isNeighbor = parsed.neighbors[selectedVertex].includes(pt.v);
    }

    const g = svgEl('g', {
      class: `vertex${isSelected ? ' vertex--selected' : ''}${isNeighbor ? ' vertex--neighbor' : ''}`,
    });

    if (!preview && onSelectVertex) {
      g.dataset.vertex = String(pt.v);
      g.setAttribute('tabindex', pt.v === (selectedVertex ?? 0) ? '0' : '-1');
      g.append(svgEl('circle', { cx: pt.x, cy: pt.y, r: 14, fill: 'transparent' }));
      g.setAttribute('role', 'button');
      g.setAttribute('aria-label', `Vertex ${pt.v}, degree ${parsed.degrees[pt.v]} in G, degree ${parsed.nonNeighbors[pt.v].length} in complement`);
      g.setAttribute('aria-pressed', String(isSelected));
      g.addEventListener('click', () => onSelectVertex(pt.v));
      g.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelectVertex(pt.v);
        }
      });
    }

    g.append(svgEl('circle', {
      cx: pt.x,
      cy: pt.y,
      r: nodeR,
      class: 'vertex-dot',
    }));

    if (!preview) {
      const label = svgEl('text', {
        x: pt.lx,
        y: pt.ly,
        class: 'vertex-label',
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
      });
      label.textContent = String(pt.v);
      g.append(label);
    }

    nodeGroup.append(g);
  }
  svg.append(nodeGroup);
  return svg;
}

async function copyLink(button, entry) {
  const target = new URL(window.location.href);
  target.hash = entry.id;
  try {
    await navigator.clipboard.writeText(target.href);
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = 'Copy link'; }, 1800);
    document.getElementById('copy-status').textContent = `Copied the link to ${entry.title}`;
  } catch {
    window.prompt('Copy this specimen link', target.href);
  }
}

function graphCard(entry) {
  const card = el('li', 'graph-card');
  const link = el('a', 'graph-link');
  link.href = `#${entry.id}`;

  const preview = el('div', 'preview');
  preview.setAttribute('aria-hidden', 'true');
  preview.append(el('span', 'tab', entry.id), buildCircleSvg(entry.parsed, { mode: 'graph', preview: true }), el('span', 'card-arrow', '↗'));

  const summary = el('div', 'card-summary');
  summary.append(
    el('p', 'card-bound', `R(${entry.s}, ${entry.t}) > ${entry.n}`),
    el('h3', 'card-title', entry.title),
    el('p', 'card-stats', `${entry.n} vertices · ${entry.edges} edges · ${entry.non_edges} non-edges`),
  );

  const author = el('p', 'byline card-author');
  renderAuthor(author, entry.author);
  link.append(preview, summary);
  const copy = el('button', 'copy', 'Copy link');
  copy.type = 'button';
  copy.addEventListener('click', () => copyLink(copy, entry));
  const credit = el('div', 'credit');
  credit.append(author, copy);
  card.append(link, credit);
  return { card, link };
}

function renderBoundsTable(tbody, graphs) {
  const rows = summarizeBounds(graphs);
  const frag = document.createDocumentFragment();
  for (const row of rows) {
    const tr = document.createElement('tr');
    const th = el('th', null, `R(${row.s}, ${row.t})`);
    th.scope = 'row';
    const tdVal = el('td', null, String(row.value));
    const tdBest = document.createElement('td');
    if (row.best) {
      const a = el('a', 'bound-link', `> ${row.best.n}`);
      a.href = `#${row.best.id}`;
      tdBest.append(a);
      if (row.best.n === row.value - 1) {
        tdBest.append(el('span', 'sharp-tag', 'sharp'));
      }
    } else {
      tdBest.textContent = '—';
    }
    const tdCount = el('td', null, String(row.count));
    tr.append(th, tdVal, tdBest, tdCount);
    frag.append(tr);
  }
  tbody.replaceChildren(frag);
}

function needsKeystrokes(target) {
  return target instanceof HTMLElement
    && (target.isContentEditable || target.matches('input, select, textarea'));
}

async function mount() {
  const get = (id) => document.getElementById(id);
  const atlasSection = get('atlas');
  const detailSection = get('detail');
  const boundsBody = get('bounds-body');
  const list = get('graph-list');
  const boundPill = get('graph-bound');
  const titleEl = get('graph-title');
  const authorEl = get('graph-author');
  const noteEl = get('graph-note');
  const proofEl = get('proof-statement');
  const statsBar = get('stats-bar');
  const inspector = get('vertex-inspector');
  const diagramsEl = get('diagrams');
  const panelGraph = get('panel-graph');
  const panelComp = get('panel-complement');
  const captionGraph = get('caption-graph');
  const captionComp = get('caption-complement');
  const svgGraph = get('svg-graph');
  const svgComp = get('svg-complement');
  const descGraph = get('graph-description');
  const descComp = get('complement-description');
  const matrixPre = get('matrix-pre');
  const modeSplitBtn = get('mode-split');
  const modeCombinedBtn = get('mode-combined');
  const clearVertexBtn = get('clear-vertex');

  const system = window.matchMedia('(prefers-color-scheme: dark)');
  let preference;
  try { preference = localStorage.getItem('ramsey-theme'); } catch {}
  function updateTheme() {
    const dark = preference ? preference === 'dark' : system.matches;
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    get('theme').setAttribute('aria-pressed', String(dark));
  }
  updateTheme();
  system.addEventListener('change', updateTheme);
  get('theme').addEventListener('click', () => {
    preference = document.documentElement.style.colorScheme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('ramsey-theme', preference); } catch {}
    updateTheme();
  });

  const { graphs, fallback } = await loadAtlas();
  get('atlas-message').hidden = !fallback;
  get('atlas-count').textContent = `${graphs.length} ${graphs.length === 1 ? 'verified witness graph' : 'verified witness graphs'}`;
  renderBoundsTable(boundsBody, graphs);

  const featured = graphs[graphs.length - 1];
  get('empty').hidden = Boolean(featured);
  get('feature').hidden = !featured;
  if (featured) {
    let flipped = false;
    const inspect = get('inspect');
    inspect.href = `#${featured.id}`;
    inspect.hidden = false;
    get('feature-id').textContent = featured.id;
    get('feature-title').textContent = featured.title;
    renderAuthor(get('feature-author'), featured.author);
    const draw = () => {
      const count = flipped ? featured.non_edges : featured.edges;
      get('featured-diagram').replaceChildren(buildCircleSvg(featured.parsed, { mode: flipped ? 'complement' : 'graph', preview: true }));
      get('face').textContent = flipped ? 'Ḡ / Reverse' : 'G / Obverse';
      get('feature-stats').textContent = `${flipped ? 'Complement' : 'Graph'} · ${featured.n} vertices · ${count} edges`;
      get('flip').setAttribute('aria-pressed', String(flipped));
    };
    get('flip').hidden = false;
    get('flip').addEventListener('click', () => { flipped = !flipped; draw(); });
    draw();
  }

  let current = null;
  let combinedMode = false;
  let selectedVertex = null;

  function renderDetailDiagrams() {
    if (!current) return;
    const { parsed } = current;
    const focusedVertex = document.activeElement?.closest('[data-vertex]');
    const focusedPanel = focusedVertex?.closest('.svg-frame');
    const onSelect = (v) => {
      selectedVertex = selectedVertex === v ? null : v;
      renderDetailDiagrams();
    };

    diagramsEl.classList.toggle('diagrams--combined', combinedMode);
    modeSplitBtn.setAttribute('aria-pressed', String(!combinedMode));
    modeCombinedBtn.setAttribute('aria-pressed', String(combinedMode));
    clearVertexBtn.hidden = selectedVertex === null;

    if (combinedMode) {
      panelComp.hidden = true;
      captionGraph.textContent = `Combined K${current.n}: solid = graph (${current.edges} edges), dashed = complement (${current.non_edges} edges)`;
      svgGraph.replaceChildren(buildCircleSvg(parsed, { mode: 'combined', selectedVertex, onSelectVertex: onSelect }));
    } else {
      panelComp.hidden = false;
      captionGraph.textContent = `Graph G — ${current.edges} edges (no K${current.s} clique)`;
      captionComp.textContent = `Complement Ḡ — ${current.non_edges} edges (no K${current.t} clique)`;
      svgGraph.replaceChildren(buildCircleSvg(parsed, { mode: 'graph', selectedVertex, onSelectVertex: onSelect }));
      svgComp.replaceChildren(buildCircleSvg(parsed, { mode: 'complement', selectedVertex, onSelectVertex: onSelect }));
    }

    if (focusedPanel) {
      const panel = combinedMode ? svgGraph : focusedPanel;
      const index = selectedVertex ?? Number(focusedVertex.dataset.vertex);
      panel.querySelector(`[data-vertex="${index}"]`)?.focus({ preventScroll: true });
    }

    if (selectedVertex === null) {
      inspector.textContent = 'Select a vertex on either circle (or press Left/Right arrows) to highlight its neighbours in G and Ḡ.';
    } else {
      const nG = parsed.neighbors[selectedVertex];
      const nC = parsed.nonNeighbors[selectedVertex];
      inspector.textContent = `Vertex ${selectedVertex} · G neighbours (${nG.length}): [${nG.join(', ')}] · Ḡ neighbours (${nC.length}): [${nC.join(', ')}]`;
    }
  }

  function route() {
    const previous = current;
    current = graphs.find(({ id }) => window.location.hash === `#${id}`) ?? null;
    selectedVertex = null;
    atlasSection.hidden = Boolean(current);
    detailSection.hidden = !current;

    if (!current) {
      document.title = 'Ramsey Atlas · A field guide to small graphs';
      const cards = graphs.map((entry) => graphCard(entry));
      list.replaceChildren(...cards.map(({ card }) => card));
      if (previous) {
        const prevLink = cards[graphs.indexOf(previous)]?.link;
        (prevLink ?? get('atlas-title')).focus();
      }
      return;
    }

    const { parsed } = current;
    const totalPairs = (current.n * (current.n - 1)) / 2;
    document.title = `${current.title} · Ramsey Atlas`;
    get('prev-graph').disabled = get('next-graph').disabled = graphs.length < 2;
    const density = ((100 * current.edges) / totalPairs).toFixed(1);
    const degText = parsed.minDeg === parsed.maxDeg
      ? `${parsed.minDeg}-regular`
      : `degrees ${parsed.minDeg}–${parsed.maxDeg}`;

    boundPill.textContent = `${current.id} · R(${current.s}, ${current.t}) > ${current.n}`;
    titleEl.textContent = current.title;
    renderAuthor(authorEl, current.author);
    noteEl.hidden = !current.author_note;
    noteEl.textContent = current.author_note ?? '';
    proofEl.textContent = proofText(current);
    statsBar.textContent = `${current.n} vertices · ${current.edges} edges (${density}%) · ${current.non_edges} non-edges · ${degText}`;
    descGraph.textContent = describeGraph(current, parsed, false);
    descComp.textContent = describeGraph(current, parsed, true);
    matrixPre.textContent = current.rows.join('\n');

    renderDetailDiagrams();
    titleEl.focus();
  }

  function backToAtlas() {
    window.location.hash = '';
  }

  function stepGraph(delta) {
    if (!current || graphs.length <= 1) {
      backToAtlas();
      return;
    }
    const idx = (graphs.indexOf(current) + delta + graphs.length) % graphs.length;
    window.location.hash = graphs[idx].id;
  }

  window.addEventListener('hashchange', route);
  get('back').addEventListener('click', backToAtlas);
  get('copy-detail').addEventListener('click', (event) => copyLink(event.currentTarget, current));
  get('prev-graph').addEventListener('click', () => stepGraph(-1));
  get('next-graph').addEventListener('click', () => stepGraph(1));
  modeSplitBtn.addEventListener('click', () => { combinedMode = false; renderDetailDiagrams(); });
  modeCombinedBtn.addEventListener('click', () => { combinedMode = true; renderDetailDiagrams(); });
  clearVertexBtn.addEventListener('click', () => {
    selectedVertex = null;
    renderDetailDiagrams();
    svgGraph.querySelector('[tabindex="0"]').focus();
  });
  document.querySelector('.skip').addEventListener('click', (event) => {
    event.preventDefault();
    get('main').focus();
  });

  document.addEventListener('keydown', (event) => {
    if (!current || event.defaultPrevented || event.isComposing || event.altKey
      || event.ctrlKey || event.metaKey || needsKeystrokes(event.target)) return;

    const focused = event.target.closest?.('[data-vertex]');
    const start = selectedVertex ?? (focused ? Number(focused.dataset.vertex) : null);
    if (event.key === 'Escape') {
      if (selectedVertex !== null) {
        selectedVertex = null;
        renderDetailDiagrams();
      } else {
        backToAtlas();
      }
    } else if (event.key === 'ArrowRight') {
      selectedVertex = start === null ? 0 : (start + 1) % current.n;
      renderDetailDiagrams();
    } else if (event.key === 'ArrowLeft') {
      selectedVertex = start === null ? current.n - 1 : (start - 1 + current.n) % current.n;
      renderDetailDiagrams();
    } else if (event.key.toLowerCase() === 'c') {
      combinedMode = !combinedMode;
      renderDetailDiagrams();
    } else {
      return;
    }
    event.preventDefault();
  });

  route();
}

if (typeof document !== 'undefined') void mount();
