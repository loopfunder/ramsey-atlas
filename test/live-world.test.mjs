import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AtlasWorld, makeReplay, pollAtlas } from '../src/live-world.js';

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

test('replay shows each historical installation only during its own lifetime', () => {
  const plan = makeReplay(graphs, {...timeline, items: [...timeline.items].reverse()});
  assert.equal(plan.steps.length, 8);
  assert.equal(plan.duration, 2000);
  assert.deepEqual(plan.frame(0).graphs, []);
  assert.deepEqual(plan.frame(3).graphs, graphs.slice(0,3));
  assert.equal(plan.frame(4).outlines[0].item_id, id);
  assert.equal(plan.frame(4).graphs.includes(graphs[3]), false);
  assert.deepEqual(plan.frame(5).outlines, []);
  assert.equal(plan.frame(6).graphs.includes(graphs[3]), true);
  assert.deepEqual(plan.frame(8).graphs, graphs);
  assert.deepEqual(makeReplay(graphs, null).frame(6).graphs, graphs);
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
