import test from 'node:test';
import assert from 'node:assert/strict';
import { connectPresence, worldPoint } from '../src/world-presence.js';

test('fake presence joins, shares stable drawer coordinates, filters self and leaves', async () => {
  let callback, left = 0, view, moves = [];
  const channel = {
    async join(project, opts) { assert.equal(project,'ramsey-atlas'); callback=opts.onChange; return channel; },
    move(point) { moves.push(point); }, leave() { left++; },
  };
  const presence = connectPresence(async () => channel, (peers,count) => { view={peers,count}; });
  await presence.set(true);
  presence.move(worldPoint('r013',.25,.75));
  assert.deepEqual(moves,[{slot:'r013', x:125, y:175}]);
  callback({enabled:true, count:54, selfKey:'abc', visitors:[
    {key:'abc',slot:'r001',x:0,y:0},
    {key:'bad',slot:'r005',x:NaN,y:0},
    ...Array.from({length:55}, () => ({slot:'r013',x:999999,y:-80,handle:'<img>'})),
  ]});
  assert.equal(view.count,54);
  assert.equal(view.peers.length,50);
  assert.deepEqual(view.peers[0],{slot:'r013',left:96,top:4,label:'a visitor'});
  await presence.set(false);
  callback({enabled:true,count:9,visitors:[]});
  assert.equal(left,1); assert.deepEqual(view,{peers:[],count:null});
});

test('late module load after opting out never joins', async () => {
  let resolve, joins=0;
  const p = connectPresence(() => new Promise(r => {resolve=r;}), () => {});
  const loading = p.set(true); await Promise.resolve();
  const hiding = p.set(false);
  resolve({join(){joins++;}});
  await Promise.all([loading,hiding]);
  assert.equal(joins,0);
});

test('hiding an in-flight join stops its channel before the remote read finishes', async () => {
  let finish, joined, left=0;
  const started=new Promise(resolve=>{joined=resolve;});
  const channel={
    join(){joined();return new Promise(resolve=>{finish=resolve;});},
    move(){}, leave(){left++;},
  };
  const p=connectPresence(async()=>channel,()=>{});
  const joining=p.set(true);
  await started;
  const hiding=p.set(false);
  assert.equal(left,1);
  finish({active:false});
  await Promise.all([joining,hiding]);
});
