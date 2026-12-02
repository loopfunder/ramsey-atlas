import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AtlasWorld, countLine, makeReplay, parseBoard, pollAtlas } from '../src/live-world.js';

const fixture = name => JSON.parse(readFileSync(new URL('./fixtures/live/' + name + '.json', import.meta.url)));
const activity = fixture('activity'), timeline = fixture('timeline');
const graphs = Array.from({length: 6}, (_, i) => ({id: 'r00' + (i+1), rows: [String(i)]}));
const packed = {graphs, open: [], fallback: false};
const id = 'r004', indexed = {...packed, graphs: graphs.filter(g => g.id !== id)};
const snapshots = fixture('transitions');

test('slot follows snapshots, release and rejection reopen it, acceptance waits for published art', () => {
  const world = new AtlasWorld();
  world.publish(indexed);
  for (const [i, state] of ['claimed', null, 'claimed', 'submitted', 'checked', 'agreeing', null, 'claimed', 'submitted', 'accepted'].entries()) {
    world.activity(snapshots[i]);
    assert.equal(world.status(id)?.state ?? null, state);
  }
  assert.equal(world.graphs.some(g => g.id === id), false);
  world.publish(packed);
  assert.equal(world.graphs.find(g => g.id === id), graphs[3]);
  assert.equal(world.arrivals.get(id).handle, '~ada');
  world.activity(snapshots.at(-1));
  assert.equal(world.graphs.some(g => g.id === id), false);
  world.publish(packed);
  assert.equal(world.graphs.some(g => g.id === id), false, 'stale publication must stay withdrawn');
});

test('recorded remove and rebuild survive duplicate activity delivery', () => {
  const world = new AtlasWorld();
  world.publish(packed);
  world.activity(activity);
  world.activity(activity);
  assert.equal(world.arrivals.size, 3);
  assert.equal(world.arrivals.get(id).handle, timeline.items[1].handle);
  assert.deepEqual(world.graphs, graphs);
  assert.equal(world.cursor, activity.cursor);
});

test('replay shows arrivals only: a removed installation never appears and its refill arrives normally', () => {
  const plan = makeReplay(graphs, {...timeline, items: [...timeline.items].reverse()});
  assert.equal(plan.steps.length, 6);
  assert.equal(plan.duration, 1500);
  assert.equal(plan.steps.some(s => s.row.handle === '~pilot-builder'), false, 'the removed pilot installation is left out');
  assert.equal(plan.steps.some(s => 'remove' in s || s.row.removed_at), false);
  assert.deepEqual(plan.frame(0).graphs, []);
  assert.deepEqual(plan.frame(3).graphs, graphs.slice(0,3));
  assert.equal(plan.steps[3].row.handle, '~sol-seed-f');
  assert.equal(plan.frame(4).graphs.includes(graphs[3]), true);
  for (let i = 0; i <= plan.steps.length; i++) assert.deepEqual(plan.frame(i).outlines, []);
  assert.deepEqual(plan.frame(6).graphs, graphs);
  assert.deepEqual(makeReplay(graphs, null).frame(6).graphs, graphs);
});

test('a removed graph never shows as an outline or a placement, even before its refill is published', () => {
  const items = [{item_id:'r004', handle:'~gone', accepted_at:'2026-12-01T10:00:00Z', removed_at:'2026-12-01T11:00:00Z'}];
  const plan = makeReplay(graphs.filter(g => g.id !== 'r004'), {project:'ramsey-atlas', items});
  assert.equal(plan.steps.length, 5);
  assert.equal(plan.steps.some(s => s.row.item_id === 'r004'), false);
});

test('the count line splits founding and contributed graphs and takes open and ticket numbers from the board', () => {
  const nine = ['r001','r002','r003','r004','r005','r006','r015','r019','r024'].map(id => ({id}));
  const items = Array.from({length: 30}, (_, i) => ({item_id: 'r0' + String(i + 4).padStart(2, '0'), state: 'open'}));
  const board = parseBoard({counters: {open: 24, taken: 0, submitted: 0, review: 0, merged: 6, declined: 0}, items});
  assert.equal(board.total, 30);
  assert.equal(countLine(nine, board), '9 graphs built: 3 founding, 6 by contributors · 24 open of 30 page slots');
  // Founding graphs are the published graphs that are not desk tickets.
  assert.equal(countLine(nine.slice(0, 5), {...board, merged: 2}), '5 graphs built: 3 founding, 2 by contributors · 24 open of 30 page slots');
  // Without a desk read: the built part only, never a local open or ticket total.
  const offline = countLine(nine, null, new Set(['r001', 'r002', 'r003']));
  assert.equal(offline, '9 graphs built: 3 founding, 6 by contributors');
  assert.doesNotMatch(offline, /open|slots/);
  assert.equal(parseBoard(null), null);
  assert.equal(parseBoard({counters: {open: 'x', merged: 1}, items}), null);
  assert.equal(parseBoard({counters: {open: 1, merged: 1}, items: []}), null);
});

test('the public feed leaves removals out', () => {
  const world = new AtlasWorld();
  world.publish(packed);
  world.activity(activity);
  // The pilot installation of r004 was removed; only the refill is an arrival and no removal is pending.
  assert.equal(world.arrivals.get(id).handle, '~sol-seed-f');
  assert.equal([...world.departures.values()].some(d => d.kind === 'removed'), false);
});

test('an unreachable desk backs off while the local publication keeps advancing', async () => {
  const world = new AtlasWorld(); world.publish(indexed); world.activity(snapshots[0]);
  let reads = 0, local = 0;
  const options = {
    readIndex: async () => (++local === 1 ? indexed : packed),
    readActivity: async cursor => { reads++; assert.equal(cursor, snapshots[0].cursor); throw Error('offline'); },
  };
  await pollAtlas(world, {...options, now: 1000});
  assert.equal(world.status(id), undefined);
  await pollAtlas(world, {...options, now: 16000});
  assert.equal(reads, 1); assert.equal(local, 2);
  assert.deepEqual(world.graphs, graphs);
  await pollAtlas(world, {...options, now: 31000, readIndex: async () => ({graphs:[], fallback:true})});
  assert.equal(reads, 2);
  assert.deepEqual(world.graphs, graphs, 'keep the last successful index through an outage');
});

test('an open publication after withdrawal clears stale art even before the next desk read', () => {
  const world=new AtlasWorld();
  world.publish(indexed);
  world.activity(snapshots.at(-1));
  world.publish(indexed);
  world.publish(packed);
  assert.deepEqual(world.graphs,graphs);
});

test('a historical acceptance does not suppress a newer live claim or become an offline arrival', () => {
  const world=new AtlasWorld();
  world.publish(indexed);
  world.activity({...snapshots[0],events:activity.events.filter(e=>e.item_id===id && e.seq<=92)});
  assert.equal(world.status(id)?.state,'claimed');
  assert.equal(world.arrivals.has(id),false);
});

test('a remove and rebuild after an empty first activity page wait for the replacement graph', () => {
  const world=new AtlasWorld();
  world.publish(packed);
  world.activity({cursor:'91',live:[],events:[]});
  world.activity({...activity,events:activity.events.filter(e=>e.seq>=92)});
  assert.equal(world.graphs.some(g=>g.id===id),false);
  world.publish(packed);
  assert.equal(world.graphs.some(g=>g.id===id),false);
  const replacement={...graphs[3],rows:['new publication']};
  world.publish({...packed,graphs:graphs.map(g=>g.id===id ? replacement : g)});
  assert.equal(world.graphs.find(g=>g.id===id),replacement);
});

test('a replacement index and desk delta give the same result whichever GET completes first', async () => {
  const next={...packed,graphs:graphs.map(g=>g.id===id?{...g,rows:['replacement']}:g)};
  for (const first of ['index','activity']) {
    const world=new AtlasWorld();
    world.publish(packed);
    world.activity({cursor:'91',events:[activity.events[0]],live:[]});
    let publish,activityReply;
    const reading=pollAtlas(world,{readIndex:()=>new Promise(r=>{publish=r;}),
      readActivity:()=>new Promise(r=>{activityReply=r;})});
    const delta=()=>activityReply({...activity,events:activity.events.slice(1)});
    if (first==='index') { publish(next); await Promise.resolve(); delta(); }
    else { delta(); await Promise.resolve(); publish(next); }
    await reading;
    assert.deepEqual(world.graphs,next.graphs,first+' arrived first');
  }
});
