import { handle, project } from './live-world.js';
import { isAtlasId } from './viewer.js';

const clamp = (v,min,max) => Math.min(max,Math.max(min,v));

// Eleven logical columns stay fixed even when the physical cabinet wraps on a phone.
export function worldPoint(slot, left=.5, top=.5) {
  const i = Number(slot.slice(1))-1;
  return {slot, x:(i%11+clamp(left,0,.99))*100, y:(Math.floor(i/11)+clamp(top,0,.99))*100};
}

function peersFrom(state) {
  const peers = [];
  for (const raw of state.visitors.slice(0,100)) {
    if (!Number.isFinite(raw?.x) || !Number.isFinite(raw.y) || (state.selfKey && raw.key===state.selfKey)) continue;
    const x = clamp(raw.x,0,1099), y = clamp(raw.y,0,1099);
    const slot = isAtlasId(raw.slot) ? raw.slot : 'r'+String(1+Math.floor(x/100)+11*Math.floor(y/100)).padStart(3,'0');
    if (!isAtlasId(slot)) continue;
    const origin = worldPoint(slot,0,0);
    peers.push({slot,left:clamp(x-origin.x,4,96),top:clamp(y-origin.y,4,96),label:handle(raw.handle)||'a visitor'});
    if (peers.length===50) break;
  }
  return peers;
}

export function connectPresence(load, draw) {
  let enabled=false, turn=0, channel, joining, queue=Promise.resolve(), timer, point, last=-Infinity;
  function flush() {
    timer=null;
    if (!point || !channel) return;
    last=performance.now();
    try { Promise.resolve(channel.move(point)).catch(() => {}); } catch {}
    point=null;
  }
  function move(next) {
    if (!enabled) return;
    point=next;
    if (!channel || timer) return;
    const delay=200-(performance.now()-last);
    if (delay<=0) flush();
    else timer=setTimeout(flush,delay);
  }
  function set(next) {
    if (enabled===next) return queue;
    enabled=next;
    const generation=++turn;
    clearTimeout(timer); timer=null; point=null; last=-Infinity;
    const previous=channel ?? joining;
    channel=joining=null;
    try { Promise.resolve(previous?.leave?.()).catch(()=>{}); } catch {}
    draw([],null);
    queue=queue.then(async () => {
      if (!next || generation!==turn) return;
      const module=await load();
      if (generation!==turn) return;
      const api=module.createPresence?.() ?? module;
      joining=api;
      const joined=await api.join(project,{onChange(state) {
        if (generation!==turn) return;
        if (!state?.enabled || !Array.isArray(state.visitors)) { draw([],null); return; }
        const peers=peersFrom(state);
        draw(peers,Number.isSafeInteger(state.count) && state.count>=0 ? state.count : null);
      }});
      if (joining===api) joining=null;
      if (joined===false || joined?.active===false) return;
      const session=typeof joined?.move==='function' ? joined : api;
      if (generation!==turn) { await session.leave(); return; }
      channel=session;
      if (point) flush();
    }).catch(() => {});
    return queue;
  }
  return {set,move};
}
