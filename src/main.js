import { mountDrawers } from './drawers.js';
import { countLine, parseBoard, readDesk, slotStatus } from './live-world.js';
import { samples } from './samples.js';
import {
  isAtlasId,
  validText,
  parseMatrix,
  circleLayout,
  proofText,
  summarizeBounds,
  tripleCensus,
  describeGraph,
} from './viewer.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function isCount(v, min, max) {
  return Number.isSafeInteger(v) && v >= min && v <= max;
}

export async function loadAtlas(fetchAtlas = fetch, signal) {
  try {
    const response = await fetchAtlas('./graphs/index.json', {cache:'no-cache', signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000)});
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
    const open = Array.isArray(data.open) ? data.open.filter(item =>
      isAtlasId(item?.item_id) && !ids.has(item.item_id) &&
      ['starter', 'standard', 'showcase'].includes(item.detail?.tier) &&
      item.detail.preview === `thumbs/slot-${item.item_id}.svg` &&
      validText(item.detail.summary, 600) && Array.isArray(item.detail.needs) &&
      item.detail.effort && item.spec) : null;
    return { graphs, open, fallback: false };
  } catch {
    return {
      graphs: samples.map((sample) => ({ ...sample, parsed: parseMatrix(sample.rows) })),
      fallback: true, open: null,
    };
  }
}

// The collection leads with the best work: highest tier first, most recent within a tier.
const TIER_RANK = { showcase: 0, standard: 1, starter: 2 };
export function bestFirst(graphs) {
  return graphs.toSorted((a, b) => (TIER_RANK[a.tier] ?? 3) - (TIER_RANK[b.tier] ?? 3) || b.id.localeCompare(a.id));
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
  const name = author === 'seed' ? 'the seed collection' : (!author || author === 'unknown') ? 'an unrecorded contributor' : author;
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

function graphCard(entry, placement, arrived) {
  const card = el('li', 'graph-card');
  card.dataset.slot = entry.id;
  if (arrived) card.classList.add('arriving');
  const link = el('a', 'graph-link');
  link.href = `#${entry.id}`;

  const preview = el('div', 'preview');
  preview.setAttribute('aria-hidden', 'true');
  const plate = el('img', 'specimen-plate');
  plate.src = `./thumbs/${entry.id}.svg`;
  plate.alt = '';
  plate.width = 200;
  plate.height = 108;
  plate.loading = 'lazy';
  preview.append(plate);

  const summary = el('div', 'card-summary');
  summary.append(
    el('p', 'card-bound', `${entry.id} · R(${entry.s}, ${entry.t}) > ${entry.n}`),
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
  if (placement) card.append(el('p', 'placement', placement));
  card.append(link, credit);
  return { card, link };
}

function slotCard(item, row, openSlot) {
  const { item_id, spec, detail } = item;
  const card = el(openSlot ? 'li' : 'article', 'slot-card');
  card.dataset.slot = item_id;
  card.dataset.state = row?.state ?? 'open';
  const image = el('img', 'slot-plate');
  image.src = `./${detail.preview}`;
  image.alt = `Unfinished ${spec.n}-vertex path study for ${item_id}`;
  image.width = 200;
  image.height = 108;
  image.loading = 'lazy';
  const body = el('div', 'slot-body');
  const heading = el('h3', 'card-title');
  if (openSlot) {
    const inspect = el('button','slot-title-button',item.title);
    inspect.type='button';
    inspect.setAttribute('aria-haspopup','dialog');
    inspect.onclick=()=>openSlot(item_id);
    heading.append(inspect);
    card.onclick=e=>{
      if (!e.target.closest('button,a,details')) openSlot(item_id);
    };
  } else {
    heading.id='slot-title';
    heading.textContent=item.title;
  }
  body.append(el('p', 'slot-meta', `${detail.tier} · ${item_id}`),
    heading,
    el('p', 'slot-description', detail.summary),
    el('p', 'slot-effort', `About ${detail.effort.minutes} min · ${detail.effort.model} effort`));
  const requirements = el('details', 'slot-requirements');
  const needs = el('ul');
  for (const line of detail.needs) needs.append(el('li', null, line));
  requirements.append(el('summary', null, 'What to build'), needs, el('p', null, detail.effort.why));
  body.append(requirements);
  if (row) body.append(el('p','slot-state',slotStatus(row)));
  else {
    const link = el('a', 'slot-link', 'Claim this spot');
    link.href = 'https://loopfunder.com/help-build/ramsey-atlas?claim=' + encodeURIComponent(item_id);
    body.append(link,el('p','slot-how','How it works — reserve this drawer on the board and give the instructions to your agent.'));
  }
  card.append(image,body);
  return card;
}

function renderCensus(tbody, rows) {
  const shapes = ['Independent triple', 'One edge and an isolated vertex', 'Two-edge path', 'Triangle'];
  const census = tripleCensus(rows);
  tbody.replaceChildren(...census.map(({count,example}, i) => {
    const row = el('tr');
    const label = el('th',null,shapes[i]);
    label.scope = 'row';
    row.append(label, el('td',null,String(count)), el('td',null,example ? example.join(', ') : '—'));
    return row;
  }));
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

  const initial = await loadAtlas();
  let graphs=[], open=null, state, selectedSlot=null, dialogKey='', slotKey='', graphKey='', featuredKey='', board=null;
  // The founding graphs are the bundled seeds; without a board read they keep the count line honest.
  const foundingIds=new Set(samples.map(sample=>sample.id));
  function renderCount() {
    if (!state) return;
    const historical=state.replaying && !state.presentDay;
    get('atlas-count').textContent=countLine(graphs,historical?null:board,foundingIds);
  }
  async function readBoard() {
    if (document.hidden) return;
    try { board=parseBoard(await readDesk('board')) ?? board; } catch {}
    renderCount(); slotKey=''; if (state) renderSlots();
  }
  const dialog=get('slot-dialog'), filter=get('slot-tier');
  function openSlot(id) {
    const item=open?.find(item=>item.item_id===id);
    if (!item || (state.replaying && !state.presentDay)) return;
    const row=state.status(id), key=JSON.stringify([item,row]);
    if (dialog.open && selectedSlot===id && dialogKey===key) return;
    selectedSlot=id;
    dialogKey=key;
    const body=get('slot-description'), wasFocused=body.contains(document.activeElement);
    body.replaceChildren(slotCard(item,row));
    if (!dialog.open) dialog.showModal();
    else if (wasFocused) get('close-slot').focus({preventScroll:true});
  }
  get('close-slot').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{ selectedSlot=null; });
  function renderSlots() {
    const items=(open ?? []).filter(item=>filter.value==='all' || item.detail.tier===filter.value);
    const key=JSON.stringify([filter.value,state.replaying,open===null,board&&[board.open,board.total,board.busy],items.map(i=>[i,state.status(i.item_id)])]);
    if (key===slotKey) return;
    slotKey=key;
    get('commissions').hidden=state.replaying;
    filter.disabled=open===null;
    const available=items.filter(item=>!state.status(item.item_id)).length;
    const occupied=items.length-available;
    // The all-tiers total is the desk's own number, the same one the count line uses.
    get('slots-count').textContent=filter.value==='all'
      ? (board ? board.open+' open of '+board.total+' page slots'+(board.busy?' · '+board.busy+' in progress':'') : '')
      : open===null?'Open-slot data is unavailable in this index.':
        available+' open '+filter.value+' '+(available===1?'slot':'slots')+(occupied?' · '+occupied+' in progress':'');
    const list=get('slot-list'), active=document.activeElement;
    const focused=list.contains(active) && active.closest('[data-slot]')?.dataset.slot;
    const existing=new Map([...list.children].map(card=>[card.dataset.slot,card]));
    for (const [index,item] of items.entries()) {
      const row=state.status(item.item_id), signature=JSON.stringify([item,row]);
      let card=existing.get(item.item_id);
      if (card?.renderKey!==signature) {
        const next=slotCard(item,row,openSlot); next.renderKey=signature;
        if (card) card.replaceWith(next);
        card=next;
      }
      if (list.children[index]!==card) list.insertBefore(card,list.children[index] ?? null);
      existing.delete(item.item_id);
    }
    for (const old of existing.values()) old.remove();
    if (focused && !active.isConnected)
      list.querySelector('[data-slot="'+focused+'"] button')?.focus({preventScroll:true});

  }
  filter.addEventListener('change', renderSlots);

  function renderFeature() {
    const featured=graphs.findLast(graph=>graph.tier==='showcase') ?? graphs.at(-1);
    const key=JSON.stringify(featured);
    if (key===featuredKey) return;
    featuredKey=key;
    get('empty').hidden=Boolean(featured) || state.replaying;
    get('feature').hidden=get('inspect').hidden=!featured;
    if (!featured) return;
    let flipped=false;
    get('inspect').href='#'+featured.id;
    get('feature-id').textContent=featured.id;
    get('feature-title').textContent=featured.title;
    renderAuthor(get('feature-author'),featured.author);
    function draw() {
      const count=flipped?featured.non_edges:featured.edges;
      get('featured-diagram').replaceChildren(buildCircleSvg(featured.parsed,{mode:flipped?'complement':'graph',preview:true}));
      get('face').textContent=flipped?'Ḡ / Reverse':'G / Obverse';
      get('feature-stats').textContent=(flipped?'Complement':'Graph')+' · '+featured.n+' vertices · '+count+' edges';
      get('flip').setAttribute('aria-pressed',String(flipped));
    }
    get('flip').hidden=false;
    get('flip').onclick=()=>{flipped=!flipped;draw();};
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
      if (open?.some(item=>'#'+item.item_id===location.hash) && !state.replaying) openSlot(location.hash.slice(1));
      if (previous) {
        const prevLink = list.querySelector('a[href="#'+previous.id+'"]');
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
    renderCensus(get('triple-body'), current.rows);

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
    const shown = bestFirst(graphs);
    const idx = (shown.findIndex(graph => graph.id === current.id) + delta + shown.length) % shown.length;
    window.location.hash = shown[idx].id;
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

  mountDrawers(initial,signal=>loadAtlas(fetch,signal),next=>{
    state=next; graphs=next.graphs; open=next.open;
    get('atlas-message').hidden=!next.fallback;
    renderSlots();
    if (dialog.open && selectedSlot) {
      if ((state.replaying && !state.presentDay) || !open?.some(item=>item.item_id===selectedSlot)) {
        const id=selectedSlot;
        dialog.close();
        get('drawer-'+id)?.focus({preventScroll:true});
      } else openSlot(selectedSlot);
    }
    renderFeature();
    renderCount();
    get('empty').hidden=Boolean(graphs.length) || state.replaying;
    const key=JSON.stringify(graphs.map(g=>[g.id,g.rows,g.title,g.author,g.author_note,g.s,g.t,state.replaying?'':state.placement(g.id)]));
    if (key===graphKey) return;
    graphKey=key;
    renderBoundsTable(boundsBody,graphs);
    const focus=document.activeElement;
    const prior=list.contains(focus)?focus.closest('[data-slot]')?.dataset.slot:null;
    list.replaceChildren(...bestFirst(graphs).map(g=>graphCard(g,state.replaying?'':state.placement(g.id),state.arrived(g.id)).card));
    if (prior) list.querySelector('[data-slot="'+prior+'"] '+(focus.tagName==='BUTTON'?'button':'a'))?.focus({preventScroll:true});
    const target=graphs.find(g=>'#'+g.id===location.hash);
    if (target?.id!==current?.id || (current && JSON.stringify(current)!==JSON.stringify(target))) route();
    else if (!current && !dialog.open && open?.some(item=>'#'+item.item_id===location.hash)) route();
  },openSlot);
  void readBoard();
  setInterval(readBoard,60000);
}

if (typeof document !== 'undefined') void mount();
