import { isAtlasId } from './viewer.js';

export const project = 'ramsey-atlas';
export const pollInterval = 15000;
const states = new Set(['claimed', 'submitted', 'checked', 'agreeing']);
const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const print = graph => graph && JSON.stringify([graph.rows, graph.title, graph.author]);

export function handle(value) {
  return typeof value === 'string' && /^[~@]?[a-z0-9][a-z0-9-]{0,38}$/i.test(value) ? value : '';
}

export function slotStatus(row) {
  if (!row) return 'Open';
  if (row.state === 'accepted') return 'Accepted · awaiting publication';
  const who = handle(row.handle);
  if (row.state === 'claimed') return who ? 'Claimed by ' + who : 'Claimed';
  return 'Being checked' + (who ? ' · ' + who : '');
}

export async function readDesk(action, cursor, signal) {
  const query = new URLSearchParams({action, project});
  if (cursor) query.set('since', cursor);
  const timeout = AbortSignal.timeout(7500);
  const response = await fetch('https://loopfunder.com/api/desk?' + query, {
    credentials: 'omit', cache: 'no-cache', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw Error('Desk unavailable');
  return response.json();
}

export class AtlasWorld {
  index = null;
  cursor = '';
  seq = -1;
  live = new Map();
  arrivals = new Map();
  withdrawn = new Map();
  departures = new Map();
  slots = new Map();
  retryAt = 0;
  failures = 0;

  get graphs() {
    return (this.index?.graphs ?? []).filter(g => !this.withdrawn.has(g.id));
  }
  status(id) {
    return this.live.get(id) ?? this.arrivals.get(id);
  }
  publish(index, now = Date.now()) {
    if (index.fallback && this.index && !this.index.fallback) return;
    const previous = new Map(this.index?.graphs.map(g => [g.id, g]));
    const present = new Set(index.graphs.map(g => g.id));
    for (const g of index.graphs) {
      if (this.withdrawn.has(g.id) && this.arrivals.has(g.id) && this.withdrawn.get(g.id) !== print(g))
        this.withdrawn.delete(g.id);
      if (this.index && !previous.has(g.id) && !this.withdrawn.has(g.id)) this.departures.delete(g.id);
      if (this.index && !previous.has(g.id) && !this.arrivals.has(g.id)) {
        this.arrivals.set(g.id, {item_id:g.id, state:'accepted', at:new Date(now).toISOString(), handle:g.author});
      }
    }
    for (const id of previous.keys()) {
      if (!present.has(id)) {
        if (!this.withdrawn.has(id)) {
          this.arrivals.delete(id);
          this.departures.set(id,{kind:'removed',at:new Date(now).toISOString()});
        }
        this.withdrawn.delete(id);
      }
    }
    // An index without the withdrawn graph confirms that publication caught up.
    for (const id of this.withdrawn.keys()) if (!present.has(id)) this.withdrawn.delete(id);
    for (const item of index.open ?? []) this.slots.set(item.item_id, item);
    this.index = index;
  }
  activity(page, priorIndex = this.index) {
    if (typeof page?.cursor !== 'string' || !Array.isArray(page.events) || !Array.isArray(page.live))
      throw Error('Invalid activity');
    const initial = this.cursor === '';
    this.live = new Map(page.live.filter(r => isAtlasId(r?.item_id) && states.has(r.state)).map(r => [r.item_id,r]));
    for (const e of [...page.events].filter(e => Number.isSafeInteger(e?.seq)).sort((a,b) => a.seq-b.seq)) {
      if (e.seq <= this.seq || !isAtlasId(e.item_id)) continue;
      this.seq = e.seq;
      if (['removed','released','rejected'].includes(e.kind)) this.departures.set(e.item_id,e);
      else this.departures.delete(e.item_id);
      if (e.kind === 'accepted') {
        this.arrivals.set(e.item_id, {...e, state:'accepted'});
        // The initial page includes prior installations of the same slot.
        const published = this.index?.graphs.find(g => g.id === e.item_id);
        if (initial || (published && print(published) !== this.withdrawn.get(e.item_id)))
          this.withdrawn.delete(e.item_id);
      } else if (e.kind === 'removed') {
        this.arrivals.delete(e.item_id);
        this.withdrawn.set(e.item_id, print(priorIndex?.graphs.find(g => g.id === e.item_id)));
      }
    }
    this.cursor = page.cursor;
  }
}

export async function pollAtlas(world, {readIndex, readActivity, now = Date.now(), signal, changed = () => {}}) {
  const priorIndex = world.index;
  await Promise.all([
    readIndex().then(index => {
      if (!signal?.aborted) { world.publish(index, now); changed(); }
    }).catch(() => {}),
    now >= world.retryAt && readActivity(world.cursor).then(page => {
      if (signal?.aborted) return;
      world.activity(page, priorIndex);
      world.failures = world.retryAt = 0;
      changed();
    }).catch(() => {
      if (signal?.aborted) return;
      world.live.clear();
      world.retryAt = now + pollInterval * 2 ** Math.min(4, ++world.failures);
      changed();
    }),
  ]);
}

// The public replay shows arrivals only. An installation the desk later removed never appears,
// and a slot filled again after a removal arrives as an ordinary placement.
export function makeReplay(graphs, timeline) {
  const rows = timeline?.project === project && Array.isArray(timeline.items) ? timeline.items : [];
  const installations = rows.filter(r => isAtlasId(r?.item_id) && validDate(r.accepted_at) && !r.removed_at);
  const current = new Set(installations.map(r => r.item_id));
  const steps = installations.map(row => ({row, time:Date.parse(row.accepted_at), at:row.accepted_at}));
  // Graphs without a desk installation (the founding graphs) are on the table before the first arrival.
  for (const graph of graphs) {
    if (!current.has(graph.id)) steps.push({
      row:{item_id:graph.id, title:graph.title, handle:graph.author}, time:-Infinity, at:null,
    });
  }
  steps.sort((a,b) => a.time-b.time || a.row.item_id.localeCompare(b.row.item_id));
  const published = new Set(graphs.map(g => g.id));
  return {
    steps, duration:Math.min(40000,steps.length*250),
    frame(position) {
      const visible = new Map();
      for (const {row} of steps.slice(0,position)) visible.set(row.item_id,row);
      if (position >= steps.length) return {graphs, outlines:[]};
      return {
        graphs: graphs.filter(g => visible.has(g.id)),
        outlines:[...visible.values()].filter(r => !published.has(r.item_id)),
      };
    },
  };
}

// One honest count line. Contributors' built pieces, open slots and the ticket total come from the
// desk's public board; founding graphs are the published graphs that are not desk tickets. Without a
// board read the line keeps to the built part and names no open or ticket numbers.
export function parseBoard(data) {
  const c = data?.counters, items = data?.items;
  if (!c || !Array.isArray(items) || !items.length) return null;
  const n = key => Number.isSafeInteger(c[key]) && c[key] >= 0 ? c[key] : null;
  if (n('open') === null || n('merged') === null) return null;
  const ids = new Set(items.map(i => i?.item_id).filter(isAtlasId));
  if (ids.size !== items.length) return null;
  return {open:n('open'), merged:n('merged'), total:ids.size, ids,
    busy:(n('taken') ?? 0) + (n('submitted') ?? 0) + (n('review') ?? 0)};
}

export function countParts(graphs, board, foundingIds = new Set()) {
  const founding = graphs.filter(g => board ? !board.ids.has(g.id) : foundingIds.has(g.id)).length;
  const contributed = board ? board.merged : graphs.length - founding;
  return {built:founding + contributed, founding, contributed,
    open:board ? board.open : null, total:board ? board.total : null};
}

export function countLine(graphs, board, foundingIds) {
  const p = countParts(graphs, board, foundingIds);
  const head = p.built + ' ' + (p.built === 1 ? 'graph' : 'graphs') + ' built: ' + p.founding + ' founding, '
    + p.contributed + ' by contributors';
  return board ? head + ' · ' + p.open + ' open of ' + p.total + ' page slots' : head;
}
